import { createHash } from "node:crypto";
import path from "node:path";
import type { ComputerFileEntry, SandboxProvider } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import { ATTACHMENT_MAX_BYTES } from "@rakazo/contracts";
import { inferAttachmentMimeType, isBackgroundRunTrigger } from "@rakazo/core";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  koalaResultFilesAttachedInTurn,
  koalaResultFilesAutoAttach,
  koalaResultFilesChatHashes,
  koalaResultFilesNamedInChat,
  koalaResultFilesTurn,
  koalaUseOrigin,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import {
  KOALA_RESULT_FILE_MISSING_NOTE,
  KOALA_RESULT_FILE_REMINDER,
  KOALA_RESULT_FILES_MAX,
  koalaClaimsFileDelivery,
  koalaNamedFiles,
  koalaResultFileCandidates,
  koalaResultFilesMoreNote,
  koalaResultFilesTooLargeNote,
  koalaResultFolderSkipped,
} from "./koala-result-file-rules.js";
import type { KoalaUseFileWorkspace } from "./koala-use-files.js";
import { koalaUseListFiles, koalaUseReadFile } from "./koala-use-files.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import { publishMessage } from "./runs/assembly/run-messages.js";
import { auditToolCall } from "./runs/tools/run-tool-audit.js";
import { recordComputerAction } from "./runs/tools/run-tools-computer.js";
import { postWorkspaceFile } from "./runs/tools/run-tools-files.js";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner («Questo fatto così
 * puoi implementarlo»). A file reached the chat only when the model called attach_file. Now, when
 * a turn ends, Koala itself attaches the new result files of that turn, without calling the model:
 *
 * - which files are new: the ones the agent's computer reports as changed since the turn began,
 *   read through the file service the tools already use (the chat's folder, and the folder a
 *   shell command starts in);
 * - never twice: a file whose content the chat already has (attach_file, an attachment copied
 *   onto the computer, a shared file of another agent) stays where it is;
 * - the same checks as attach_file: the file service keeps paths inside the chat's folder and
 *   the agent's own, the computer lists no symbolic links, and a file that changed while it was
 *   read is left for the next turn;
 * - each file is the agent's own message and artifact, as with attach_file, so its level of
 *   confidentiality and its author are the ones of today.
 *
 * And when a reply says «te l'ho allegato» with nothing attached and nothing to deliver, the
 * agent gets one fixed reminder inside the same turn; if still no file comes, the person reads a
 * discreet line.
 */

/** Folders listed at most, and how deep: a listing is one command on the agent's computer. */
const MAX_FOLDERS = 40;
const MAX_DEPTH = 3;
/** Bytes read at most in one turn to choose and send the files. */
const MAX_READ_BYTES = 50 * 1024 * 1024;
/** The computer's clock and the database's are the same machine's; one second of slack. */
const CLOCK_SLACK_MS = 1_000;

export type KoalaResultFilesDeps = {
  sandbox: SandboxProvider;
  maxUploadSizeBytes?: number;
};

export type KoalaResultFile = { path: string; bytes: Uint8Array; hash: string };
export type KoalaResultSelection = {
  /** The files to attach, oldest first, so the chat reads in the order they were made. */
  send: KoalaResultFile[];
  /** New result files over the limit of one reply: they stay in the folder. */
  rest: string[];
  /** New result files larger than an attachment may be. */
  tooLarge: string[];
};

const EMPTY: KoalaResultSelection = { send: [], rest: [], tooLarge: [] };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Every file under the roots, without entering hidden or working folders. */
async function listUnder(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  roots: readonly string[],
) {
  const files: ComputerFileEntry[] = [];
  let folders = 0;
  const walk = async (folder: string, depth: number) => {
    if (folders >= MAX_FOLDERS) return;
    folders += 1;
    for (const entry of await koalaUseListFiles(sandbox, workspace, folder)) {
      if (entry.kind !== "dir") files.push(entry);
      else if (depth < MAX_DEPTH && !koalaResultFolderSkipped(entry.path))
        await walk(entry.path, depth + 1);
    }
  };
  for (const root of roots) await walk(root, 0);
  return files;
}

/**
 * The new result files of a turn on the agent's computer, checked and read, ready to attach.
 * `roots` are paths of the file tools: "" is the chat's folder, "common" the agent's own.
 */
export async function koalaResultFilesSelect(
  deps: KoalaResultFilesDeps,
  workspace: KoalaUseFileWorkspace,
  input: {
    roots: readonly string[];
    sinceMs: number;
    /** The content the chat already has, by SHA-256. */
    chatHashes: ReadonlySet<string>;
    max?: number;
  },
): Promise<KoalaResultSelection> {
  if (!input.roots.length) return EMPTY;
  const maxBytes = deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES;
  const max = input.max ?? KOALA_RESULT_FILES_MAX;
  const listed = await listUnder(deps.sandbox, workspace, input.roots);
  const candidates = koalaResultFileCandidates(listed, input.sinceMs - CLOCK_SLACK_MS).filter(
    (entry) => inferAttachmentMimeType(path.posix.basename(entry.path)) !== null,
  );
  const tooLarge = candidates.filter((entry) => entry.size > maxBytes).map((entry) => entry.path);
  const picked: Array<KoalaResultFile & { entry: ComputerFileEntry }> = [];
  const rest: string[] = [];
  const seen = new Set<string>();
  let read = 0;
  for (const entry of candidates) {
    if (entry.size > maxBytes) continue;
    if (picked.length >= max || read + entry.size > MAX_READ_BYTES) {
      rest.push(entry.path);
      continue;
    }
    const bytes = await koalaUseReadFile(deps.sandbox, workspace, entry.path, { maxBytes }).catch(
      () => null,
    );
    if (!bytes) continue;
    read += bytes.byteLength;
    const hash = sha256(bytes);
    if (input.chatHashes.has(hash) || seen.has(hash)) continue;
    seen.add(hash);
    picked.push({ path: entry.path, bytes, hash, entry });
  }
  // A file still being written is left for the next turn: its size and date must be the ones
  // listed before it was read.
  const after = new Map<string, ComputerFileEntry>();
  for (const folder of new Set(picked.map((file) => path.posix.dirname(file.path)))) {
    const where = folder === "." ? "" : folder;
    for (const entry of await koalaUseListFiles(deps.sandbox, workspace, where))
      after.set(entry.path, entry);
  }
  const stable = picked.filter((file) => {
    const now = after.get(file.path);
    return (
      now !== undefined &&
      now.size === file.entry.size &&
      now.modified === file.entry.modified &&
      file.bytes.byteLength === file.entry.size
    );
  });
  return {
    send: stable
      .map(({ path: filePath, bytes, hash }) => ({ path: filePath, bytes, hash }))
      .reverse(),
    rest,
    tooLarge,
  };
}

function sizeLabel(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function turnWorkspace(ctx: RunContext): KoalaUseFileWorkspace | undefined {
  const computer = ctx.computer.lazy.ready;
  if (!computer) return undefined;
  return {
    prisma: ctx.deps.prisma,
    botId: ctx.bot.id,
    computerMode: ctx.computer.mode,
    computer: async () => computer,
    context: ctx.context,
  };
}

/** How many tool calls the turn has finished: a selection made at this count is still current. */
const toolCount = (ctx: RunContext) => ctx.state.toolResults.size;

/**
 * The files this turn would deliver now. Empty when the switch is off, when the turn did not use
 * its computer, or when it posts no message. The result is kept until the next tool call, so the
 * reminder's check and the end of the turn read the computer once.
 */
async function turnSelection(ctx: RunContext): Promise<KoalaResultSelection> {
  const { deps, run } = ctx;
  const cached = ctx.state.koalaResultFiles;
  if (cached && cached.toolCount === toolCount(ctx)) return cached.selection;
  const workspace = turnWorkspace(ctx);
  let selection = EMPTY;
  if (
    workspace &&
    deps.artifacts &&
    !isBackgroundRunTrigger(run.trigger) &&
    (await koalaResultFilesAutoAttach(deps.prisma, run.spaceId))
  ) {
    const turn = await koalaResultFilesTurn(deps.prisma, run);
    const origin = await koalaUseOrigin(deps.prisma, ctx.context);
    // In a person's private chat the file tools work in the chat's own folder; a shell command
    // starts in the agent's folder, which every chat of the agent shares. What is new there is
    // this turn's only when no other turn of the agent ran meanwhile.
    const privateFolder = origin?.chatScoped === true && origin.personal === true;
    const roots = privateFolder
      ? turn.otherTurn
        ? [""]
        : ["", "common"]
      : turn.otherTurn
        ? []
        : [""];
    if (turn.otherTurn)
      getLogger().info("koala result files: agent's folder skipped, another turn ran meanwhile", {
        "run.id": ctx.runId,
      });
    if (turn.startedAt && roots.length)
      selection = await koalaResultFilesSelect(
        { sandbox: deps.sandbox, maxUploadSizeBytes: deps.maxUploadSizeBytes },
        workspace,
        {
          roots,
          sinceMs: turn.startedAt.getTime(),
          chatHashes: await koalaResultFilesChatHashes(deps.prisma, {
            spaceId: run.spaceId,
            threadId: run.threadId,
            runId: run.id,
          }),
        },
      );
  }
  ctx.state.koalaResultFiles = { toolCount: toolCount(ctx), selection };
  return selection;
}

/** Attach the turn's new result files and say which ones stayed behind. */
async function deliver(ctx: RunContext) {
  const { deps, run } = ctx;
  const selection = await turnSelection(ctx);
  let sent = 0;
  for (const file of selection.send) {
    const call = { executionId: `${ctx.runId}:koala-result-file:${file.hash.slice(0, 24)}` };
    try {
      const saved = await postWorkspaceFile(ctx, call, file.path, file.bytes);
      sent += 1;
      await recordComputerAction(ctx, call, "attach_file", file.path, {
        bytes: file.bytes.byteLength,
      });
      await auditToolCall(
        ctx,
        "attach_file",
        "success",
        { automatic: true, artifactId: saved.artifactId, bytes: file.bytes.byteLength },
        {
          action: "koala.result_file.attached",
          actor: { type: "bot", id: ctx.bot.id, label: ctx.bot.name },
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "could not attach file";
      await recordComputerAction(ctx, call, "attach_file", file.path, { error: message });
      getLogger().warn("koala result file not attached", {
        "run.id": ctx.runId,
        "error.message": message.slice(0, 200),
      });
    }
  }
  const notes: MessageBlock[] = [];
  if (selection.rest.length)
    notes.push({ kind: "meta", text: koalaResultFilesMoreNote(selection.rest) });
  if (selection.tooLarge.length)
    notes.push({
      kind: "meta",
      text: koalaResultFilesTooLargeNote(
        selection.tooLarge,
        sizeLabel(deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES),
      ),
    });
  if (notes.length) await publishMessage(deps, run, "system", notes, false);
  // What was sent is in the chat now: a later look must read the computer again.
  ctx.state.koalaResultFiles = undefined;
  return { sent, rest: selection.rest.length, tooLarge: selection.tooLarge.length };
}

/** End of a turn, before its reply is finalized. Never fatal: the turn's work stands. */
export async function koalaResultFilesAfterTurn(ctx: RunContext) {
  if (ctx.state.handedOff) return;
  try {
    const outcome = await deliver(ctx);
    if (outcome.sent || outcome.rest || outcome.tooLarge)
      getLogger().info("koala result files delivered", { "run.id": ctx.runId, ...outcome });
  } catch (error) {
    getLogger().warn("koala result files delivery failed", {
      "run.id": ctx.runId,
      "error.message": error instanceof Error ? error.message.slice(0, 200) : String(error),
    });
  }
}

/**
 * The model stopped with `text` as its answer. When the answer says a file was delivered and the
 * turn has neither attached one nor made one Koala will deliver, the agent gets the one reminder
 * of the turn: the returned text goes to the model as the next message, in the same turn.
 */
export async function koalaResultFilesBeforeStop(
  ctx: RunContext,
  text: string,
): Promise<string | undefined> {
  const { deps, run } = ctx;
  const { reply } = ctx.state;
  try {
    if (reply.koalaFileReminderSent || ctx.state.handedOff) return undefined;
    if (isBackgroundRunTrigger(run.trigger) || !koalaClaimsFileDelivery(text)) return undefined;
    if ((await koalaResultFilesAttachedInTurn(deps.prisma, run)) > 0) return undefined;
    // «Te l'ho allegato prima»: a file with that name is already in this chat.
    if (await koalaResultFilesNamedInChat(deps.prisma, run, koalaNamedFiles(text)))
      return undefined;
    const selection = await turnSelection(ctx);
    if (selection.send.length || selection.rest.length || selection.tooLarge.length)
      return undefined;
    reply.koalaFileReminderSent = true;
    await auditToolCall(
      ctx,
      "attach_file",
      "failure",
      { automatic: true, reason: "claimed_not_attached" },
      {
        action: "koala.result_file.reminder",
        actor: { type: "system", label: "Koala" },
      },
    );
    return KOALA_RESULT_FILE_REMINDER;
  } catch (error) {
    getLogger().warn("koala result files reminder check failed", {
      "run.id": ctx.runId,
      "error.message": error instanceof Error ? error.message.slice(0, 200) : String(error),
    });
    return undefined;
  }
}

/**
 * After the reply went out: the agent was reminded and still no file came, so the person reads
 * one discreet line under the reply. Never fatal: the run is already completed.
 */
export async function koalaResultFilesAfterReply(ctx: RunContext) {
  const { deps, run } = ctx;
  if (!ctx.state.reply.koalaFileReminderSent || ctx.state.handedOff) return;
  try {
    if ((await koalaResultFilesAttachedInTurn(deps.prisma, run)) > 0) return;
    const blocks: MessageBlock[] = [{ kind: "meta", text: KOALA_RESULT_FILE_MISSING_NOTE }];
    const eventSeq = await deps.prisma.$transaction(async (tx) => {
      const message = await createThreadMessageInTransaction(tx, {
        threadId: run.threadId,
        role: "system",
        blocks,
        botId: ctx.bot.id,
      });
      const event = await appendEventInTransaction(tx, {
        spaceId: run.spaceId,
        threadId: run.threadId,
        botId: ctx.bot.id,
        type: "thread.message.created",
        payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
      });
      return event.seq;
    });
    await deps.events.notify(run.threadId, eventSeq).catch(() => undefined);
  } catch (error) {
    getLogger().error("koala result files missing note", error);
  }
}
