import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type {
  AdapterContext,
  ArtifactStore,
  CommandRequest,
  ComputerRef,
  ProcessEvent,
} from "@rakazo/adapter-kit";
import { attachmentComputerPath } from "@rakazo/core";
import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { koalaVerifiedAttachmentIds } from "./koala-use-attachments.js";
import { koalaUseConsentedCall, koalaUsePrepareConsent } from "./koala-use-consent.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { fileTools } from "./runs/tools/run-tools-files.js";
import { messagingTools } from "./runs/tools/run-tools-messaging.js";
import { materializeCurrentTurnFiles } from "./storage/thread-artifacts.js";
import type { RunWorkspace } from "./tools/workspace-file-tools.js";
import { listFilesFromTool, readFileFromTool } from "./tools/workspace-file-tools.js";

vi.mock("./runs/tools/run-tools-computer.js", () => ({
  recordComputerAction: vi.fn(async () => undefined),
}));
const sent = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true, botId: "invented-peer", name: "Peer", note: "Sent" })),
);
vi.mock("./messaging/bot-messages.js", () => ({ messageBot: sent }));

/** Test-only filesystem under the task's artifact directory; never a host-computer provider. */
class FileSandbox extends FakeSandboxProvider {
  constructor(readonly root: string) {
    super();
  }
  async environment() {
    return { platform: "test", home: this.root, shell: "test" };
  }
  private local(value: string) {
    const target = path.resolve(this.root, value);
    if (!target.startsWith(`${this.root}/`) && target !== this.root)
      throw new Error("File not found");
    return target;
  }
  override async readFile(_computer: ComputerRef, value: string) {
    return new Uint8Array(await readFile(this.local(value)));
  }
  override async writeFile(_computer: ComputerRef, file: { path: string; content: Uint8Array }) {
    const target = this.local(file.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  override async listFiles(_computer: ComputerRef, value: string) {
    const directory = this.local(value);
    return Promise.all(
      (await readdir(directory, { withFileTypes: true })).map(async (entry) => ({
        path: path.posix.join(value, entry.name),
        kind: entry.isDirectory() ? ("dir" as const) : ("file" as const),
        size: (await stat(path.join(directory, entry.name))).size,
      })),
    );
  }
  override async koalaResolveWorkspacePaths(_computer: ComputerRef, paths: string[]) {
    return Promise.all(
      paths.map(async (value) => {
        let current = this.local(value);
        let suffix = "";
        for (;;) {
          try {
            current = path.join(await realpath(current), suffix);
            break;
          } catch {
            suffix = path.join(path.basename(current), suffix);
            current = path.dirname(current);
          }
        }
        return current === this.root || current.startsWith(`${this.root}/`)
          ? path.relative(this.root, current)
          : null;
      }),
    );
  }
  override async *execute(
    _computer: ComputerRef,
    request: CommandRequest,
  ): AsyncIterable<ProcessEvent> {
    if (
      request.argv[0] !== "python3" ||
      request.argv[1] !== "-c" ||
      !request.argv[2]?.startsWith("# koala-use-files")
    )
      throw new Error("Unexpected test command");
    try {
      const result = await promisify(execFile)("/usr/bin/python3", request.argv.slice(1), {
        cwd: this.root,
        timeout: 5000,
      });
      yield { type: "stdout", data: result.stdout };
      yield { type: "exit", code: 0 };
    } catch {
      yield { type: "exit", code: 1 };
    }
  }
}
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala file isolation on restricted PostgreSQL and real resolved paths", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let root: string;
  let sandbox: FileSandbox;
  const ref = {
    id: "invented-computer",
    botId: "test",
    kind: "fake",
    providerRef: "test",
  } as ComputerRef;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise private workspace files", action);
  const context = (person: keyof typeof fixture.runs): AdapterContext => ({
    ...fixture.runs[person],
    runId: fixture.runs[person].id,
    operationId: "test",
    traceId: "test",
    signal: new AbortController().signal,
  });
  const workspace = (person: keyof typeof fixture.runs): RunWorkspace =>
    ({
      botId: fixture.id("bot"),
      computerMode: "dedicated",
      computer: async () => ref,
      context: context(person),
      markDirty() {},
      runSecrets: [],
      prisma: fixture.db,
    }) as RunWorkspace;
  const ctx = (person: keyof typeof fixture.runs) =>
    ({
      deps: { prisma: fixture.db, sandbox },
      run: fixture.runs[person],
      runId: fixture.runs[person].id,
      thread: { id: fixture.runs[person].threadId },
      bot: { id: fixture.id("bot"), name: "Invented agent" },
      context: context(person),
      computer: { mode: "dedicated", get: async () => ref, checkpoint: { markDirty() {} } },
      secrets: [],
    }) as unknown as RunContext;
  const write = (person: keyof typeof fixture.runs, name: string, content: string) =>
    worker(() =>
      fileTools.write_file!(ctx(person), {
        name: "write_file",
        args: { path: name, content },
        executionId: "test",
        finish: async (value: unknown) => value,
      } as unknown as ToolCall),
    );
  const read = (person: keyof typeof fixture.runs, name: string) =>
    worker(async () => {
      try {
        return await readFileFromTool(sandbox, workspace(person), { path: name });
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    });
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    root = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/files-",
    );
    root = await realpath(root);
    sandbox = new FileSandbox(root);
    await writeFile(path.join(root, "legacy.txt"), "Legacy common text");
    await write("M", "private.txt", "Private invented file eucalyptus-591");
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it.each(["N", "T", "A", "M2", "automatic"] as const)(
    "hides private file content and names from %s",
    async (person) => {
      expect(await read(person, "private.txt")).toEqual(await read(person, "missing.txt"));
      const listing = await worker(() =>
        listFilesFromTool(sandbox, workspace(person), { path: "" }),
      );
      expect(JSON.stringify(listing)).not.toContain("private.txt");
    },
  );
  it("keeps the current chat's file and legacy common file readable", async () => {
    expect(await read("M", "private.txt")).toHaveProperty(
      "content",
      "Private invented file eucalyptus-591",
    );
    expect(await read("M", "common/legacy.txt")).toHaveProperty("content", "Legacy common text");
    expect(await read("automatic", "legacy.txt")).toHaveProperty("content", "Legacy common text");
  });
  it("grants a shared reader this chat's folder and revokes it on the next read", async () => {
    await fixture.share("N");
    const oldRun = { ...fixture.runs.N };
    await fixture.owner.query('UPDATE messages SET "threadId"=$1,seq=20 WHERE id=$2', [
      fixture.id("private"),
      fixture.runs.N.sourceMessageId,
    ]);
    await fixture.owner.query('UPDATE runs SET "threadId"=$1 WHERE id=$2', [
      fixture.id("private"),
      fixture.runs.N.id,
    ]);
    fixture.runs.N.threadId = fixture.id("private");
    try {
      expect(await read("N", "private.txt")).toHaveProperty(
        "content",
        "Private invented file eucalyptus-591",
      );
      await fixture.revoke("N");
      expect(await read("N", "private.txt")).toEqual(await read("N", "missing.txt"));
    } finally {
      await fixture.owner.query('UPDATE runs SET "threadId"=$1 WHERE id=$2', [
        oldRun.threadId,
        oldRun.id,
      ]);
      await fixture.owner.query('UPDATE messages SET "threadId"=$1,seq=1 WHERE id=$2', [
        oldRun.threadId,
        oldRun.sourceMessageId,
      ]);
      fixture.runs.N.threadId = oldRun.threadId;
    }
  });
  it("requires human consent for a common file and preserves a denied new draft privately", async () => {
    const request = {
      name: "write_file",
      args: { path: "common/published.txt", content: "Exact new common file text" },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(ctx("M"), request));
    expect(request.koalaUseConsent).toBe("file");
    expect(request.fleetSummary?.lines.join("\n")).toContain("Exact new common file text");
    const execute = (approved: boolean) =>
      worker(async () => {
        const call = {
          name: request.name,
          args: request.args,
          claimedEffect: approved,
          bypassApproval: !approved,
          applied: { effect: { status: approved ? "approved" : "intended" } },
          executionId: "test",
          finish: async (value: unknown) => value,
        } as unknown as ToolCall;
        return koalaUseConsentedCall(ctx("M"), request, call, () =>
          fileTools.write_file!(ctx("M"), call),
        );
      });
    await execute(false);
    expect(await read("N", "common/published.txt")).toEqual(await read("N", "missing.txt"));
    const privateListing = await worker(() =>
      listFilesFromTool(sandbox, workspace("M"), { path: "" }),
    );
    expect(JSON.stringify(privateListing)).toContain("publication-");
    await execute(true);
    expect(await read("N", "common/published.txt")).toHaveProperty(
      "content",
      "Exact new common file text",
    );
  });
  it.each(["common/shared/audience.txt", "common/agent-audience.txt"])(
    "discloses the company audience for a team-computer publication at %s",
    async (filePath) => {
      const run = ctx("M");
      run.computer.mode = "team";
      const request = {
        name: "write_file",
        args: { path: filePath, content: "Exact company-visible file text" },
      } as unknown as ToolRequest;
      await worker(() => koalaUsePrepareConsent(run, request));
      expect(request.koalaUseConsent).toBe("file");
      expect(request.fleetSummary?.useConsent?.audience).toEqual({ kind: "company" });
      expect(request.fleetSummary?.lines).toContain("Everyone in the company will see it.");
    },
  );
  it("copies an attachment into its chat instead of the common agent home", async () => {
    const bytes = new TextEncoder().encode("Private attachment eucalyptus-592");
    const artifact = await worker(() =>
      fixture.db.artifact.create({
        data: {
          id: fixture.id("attachment"),
          spaceId: fixture.id("space"),
          userId: fixture.id("M"),
          botId: fixture.id("bot"),
          runId: fixture.runs.M.id,
          name: "private-attachment.txt",
          mimeType: "text/plain",
          size: bytes.byteLength,
          hash: createHash("sha256").update(bytes).digest("hex"),
          storageKey: "invented-key",
        },
      }),
    );
    await fixture.owner.query(
      'INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [fixture.id("private"), artifact.id],
    );
    const attached = {
      kind: "file",
      artifactId: artifact.id,
      name: artifact.name,
      mimeType: artifact.mimeType,
      size: artifact.size,
    };
    const verified = (person: "M" | "N") =>
      worker(() => koalaVerifiedAttachmentIds(fixture.db, context(person), [artifact.id]));
    expect(await verified("M")).toEqual([]);
    await worker(() =>
      fixture.db.message.update({
        where: { id: fixture.runs.M.sourceMessageId! },
        data: { blocks: [attached] },
      }),
    );
    expect(await verified("M")).toEqual([artifact.id]);
    expect(await verified("N")).toEqual([]);
    const files = await worker(() =>
      materializeCurrentTurnFiles(
        {
          prisma: fixture.db,
          sandbox,
          artifacts: {
            get: async () => bytes,
          } as unknown as ArtifactStore,
        },
        [
          {
            kind: "file",
            artifactId: artifact.id,
            name: artifact.name,
            mimeType: artifact.mimeType,
            size: artifact.size,
          },
        ],
        {
          context: context("M") as AdapterContext & { botId: string },
          computer: async () => ref,
          computerMode: "dedicated",
        },
      ),
    );
    expect(files[0]?.path).toBe(attachmentComputerPath(artifact.id, artifact.mimeType));
    expect(await read("N", `common/${files[0]!.path}`)).toEqual(await read("N", "missing.txt"));
    expect(await read("M", files[0]!.path)).toHaveProperty(
      "content",
      "Private attachment eucalyptus-592",
    );
  });
  it("uses the fixed provider-side Python resolver to reject linked private paths", async () => {
    const saved = sandbox.koalaResolveWorkspacePaths;
    Object.defineProperty(sandbox, "koalaResolveWorkspacePaths", {
      value: undefined,
      configurable: true,
    });
    try {
      expect(await read("M", "private.txt")).toHaveProperty(
        "content",
        "Private invented file eucalyptus-591",
      );
      expect(
        await read(
          "N",
          `.koala-use/chats/${Buffer.from(fixture.id("private")).toString("base64url")}/private.txt`,
        ),
      ).toEqual(await read("N", "missing.txt"));
    } finally {
      Object.defineProperty(sandbox, "koalaResolveWorkspacePaths", {
        value: saved,
        configurable: true,
      });
    }
  });
  it("rejects absolute paths, traversal, other chat directories and a symlink to another chat", async () => {
    const privatePath = `.koala-use/chats/${Buffer.from(fixture.id("private")).toString("base64url")}/private.txt`;
    await symlink(path.join(root, privatePath), path.join(root, "private-link.txt"));
    for (const name of [
      privatePath,
      `../${path.basename(root)}/${privatePath}`,
      path.join(root, privatePath),
      "common/private-link.txt",
    ])
      expect(await read("N", name)).toEqual(await read("N", "missing.txt"));
  });
  it("cannot disclose a private file through shared-computer bot messaging", async () => {
    const current = ctx("automatic");
    current.bot.computerId = "invented-shared-computer";
    const recipients = vi.spyOn(fixture.db.bot, "findMany").mockResolvedValue([
      {
        id: "invented-peer",
        name: "Peer",
        computerId: "invented-shared-computer",
        computerSwitching: false,
      },
    ] as never);
    try {
      const privatePath = `.koala-use/chats/${Buffer.from(fixture.id("private")).toString("base64url")}/private.txt`;
      const result = await worker(() =>
        messagingTools.message_bot!(current, {
          name: "message_bot",
          args: { bot_id: "invented-peer", message: "Invented message", files: [privatePath] },
          finish: async (value: unknown) => value,
        } as unknown as ToolCall),
      );
      expect(result).toHaveProperty("error");
      expect(sent).not.toHaveBeenCalled();
    } finally {
      recipients.mockRestore();
    }
  });
  it("refuses publication when the existing file cannot be read for a verifiable version", async () => {
    await sandbox.writeFile(ref, {
      path: "unreadable-common.txt",
      content: Buffer.from("Existing common content"),
    });
    const original = sandbox.readFile.bind(sandbox);
    const read = vi.spyOn(sandbox, "readFile").mockImplementation(async (computer, value) => {
      if (value === "unreadable-common.txt") throw new Error("Storage temporarily unavailable");
      return original(computer, value);
    });
    try {
      await expect(
        worker(() =>
          koalaUsePrepareConsent(ctx("M"), {
            name: "write_file",
            args: { path: "common/unreadable-common.txt", content: "Proposed replacement" },
          } as unknown as ToolRequest),
        ),
      ).rejects.toThrow("Storage temporarily unavailable");
      expect(await readFile(path.join(root, "unreadable-common.txt"), "utf8")).toBe(
        "Existing common content",
      );
    } finally {
      read.mockRestore();
    }
  });
});
