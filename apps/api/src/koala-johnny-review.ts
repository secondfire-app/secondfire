import { ORPCError } from "@orpc/server";
import type {
  Actor,
  KoalaJohnnyChatRead,
  KoalaJohnnyReviewReport,
  KoalaJohnnyReviewSettingDto,
} from "@rakazo/contracts";
import type { KoalaReviewSignal } from "@rakazo/core";
import {
  KOALA_REVIEW_REPORT_MAX_LINES,
  KOALA_REVIEW_TURNS_PER_CHAT,
  koalaReviewChatSummary,
  koalaReviewClip,
  koalaReviewSignals,
  koalaReviewSteps,
  koalaReviewTurnLines,
} from "@rakazo/core";
import type { KoalaJohnnyReviewChat, KoalaJohnnyReviewTurn, PrismaClient } from "@rakazo/db";
import {
  getKoalaJohnnyReview,
  KOALA_JOHNNY_CHECK_EVERY_MS,
  KOALA_JOHNNY_CHECK_STALE_MS,
  KoalaJohnnyCheckWaitError,
  koalaCompanyMayManage,
  koalaJohnnyReviewAsk,
  koalaJohnnyReviewCovered,
  koalaJohnnyReviewDeliveredKeys,
  koalaJohnnyReviewEndedRuns,
  koalaJohnnyReviewFindChat,
  koalaJohnnyReviewFinish,
  koalaJohnnyReviewJohnnyAccounts,
  koalaJohnnyReviewLastCovered,
  koalaJohnnyReviewLatest,
  koalaJohnnyReviewMarkDelivered,
  koalaJohnnyReviewMayManage,
  koalaJohnnyReviewMessages,
  koalaJohnnyReviewRecord,
  koalaJohnnyReviewStart,
  koalaJohnnyReviewTurn,
  koalaJohnnyReviewUnanswered,
  recordSecurityEvent,
} from "@rakazo/db";
import type { RouterDeps } from "./router.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: «Johnny legge le chat per trovare
 * errori» (request of the owner). With the space switch on, Johnny's account, and only it, reads
 * the space's chats in read only: the daily report of the turns with a sign of a problem, and a
 * full read of one chat on request. Johnny gets no membership of any chat; every chat read leaves
 * a row in the security log (who, which chat, when). Every refusal is «not found», whatever the
 * reason, so nobody learns from it whether a chat or a switch exists.
 */
type Deps = Pick<RouterDeps, "prisma" | "env">;

const HOUR_MS = 60 * 60 * 1000;
/** A person's message counts as unanswered only after this long without a reply. */
export const KOALA_REVIEW_UNANSWERED_AFTER_MS = 10 * 60 * 1000;
const DEFAULT_READ = 30;

function notFound() {
  return new ORPCError("NOT_FOUND", { message: "Not found" });
}

/** The installation has a Johnny who could read: Johnny on and his account named. */
export function koalaJohnnyReviewAvailable(env: Deps["env"]): boolean {
  return env.koalaJohnnyEnabled === true && Boolean(env.koalaJohnnyReviewerUserId);
}

/**
 * The gate of every reviewer procedure: the installation's Johnny, his own account, still owner or
 * administrator of the company, in a space whose switch is on. Returns when the switch turned on.
 */
export async function requireKoalaJohnnyReviewer(deps: Deps, actor: Actor): Promise<Date> {
  if (!koalaJohnnyReviewAvailable(deps.env)) throw notFound();
  if (actor.userId !== deps.env.koalaJohnnyReviewerUserId) throw notFound();
  if (!(await koalaCompanyMayManage(deps.prisma, actor))) throw notFound();
  const setting = await getKoalaJohnnyReview(deps.prisma, actor.spaceId);
  if (!setting.enabled || !setting.enabledAt) throw notFound();
  return new Date(setting.enabledAt);
}

export async function koalaJohnnyReviewStatus(
  deps: Deps,
  actor: Actor,
  now = new Date(),
): Promise<KoalaJohnnyReviewSettingDto> {
  const available = koalaJohnnyReviewAvailable(deps.env);
  const [setting, canManage, latest] = await Promise.all([
    getKoalaJohnnyReview(deps.prisma, actor.spaceId),
    koalaJohnnyReviewMayManage(deps.prisma, actor),
    koalaJohnnyReviewLatest(deps.prisma, actor.spaceId),
  ]);
  const last = latest.last;
  const at = last ? new Date(last.finishedAt ?? last.startedAt ?? last.requestedAt) : null;
  // A check the bridge never finished within half an hour did not happen.
  const stale =
    last &&
    (last.status === "requested" || last.status === "running") &&
    now.getTime() - new Date(last.requestedAt).getTime() > KOALA_JOHNNY_CHECK_STALE_MS;
  const nextAt = latest.lastAskedAt
    ? new Date(latest.lastAskedAt.getTime() + KOALA_JOHNNY_CHECK_EVERY_MS)
    : null;
  return {
    available,
    enabled: available && setting.enabled,
    canManage,
    lastCheck:
      last && at
        ? {
            status: stale
              ? "failed"
              : last.status === "done" || last.status === "failed"
                ? last.status
                : "running",
            at: at.toISOString(),
            source: last.source,
          }
        : null,
    nextCheckAt: nextAt && nextAt > now ? nextAt.toISOString() : null,
  };
}

/** Why a check asked now cannot start yet, with the time it can be asked again, in Italian. */
export function koalaJohnnyCheckWaitMessage(nextAt: Date) {
  const time = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
  }).format(nextAt);
  return `Johnny ha già un controllo chiesto da meno di 15 minuti. Puoi chiederlo di nuovo dalle ${time}.`;
}

/**
 * Ask Johnny for a check now: from the button (owner and administrators) or from a chat
 * («@Johnny controlla le chat», any person of the company). Only with the switch on; at most one
 * every 15 minutes per space (KoalaJohnnyCheckWaitError says from when).
 */
export async function koalaJohnnyReviewAskNow(
  deps: Deps,
  actor: Actor,
  source: "button" | "mention",
) {
  if (!koalaJohnnyReviewAvailable(deps.env)) throw notFound();
  const setting = await getKoalaJohnnyReview(deps.prisma, actor.spaceId);
  if (!setting.enabled) throw notFound();
  if (source === "button" && !(await koalaJohnnyReviewMayManage(deps.prisma, actor)))
    throw new ORPCError("FORBIDDEN", {
      message: "Solo il proprietario e gli amministratori possono chiedere un controllo.",
    });
  return koalaJohnnyReviewAsk(deps.prisma, actor, source);
}

export function isKoalaJohnnyCheckWait(error: unknown): error is KoalaJohnnyCheckWaitError {
  return error instanceof KoalaJohnnyCheckWaitError;
}

/** One row in the security log for each chat Johnny read. */
async function logChatReads(
  actor: Actor,
  reads: ReadonlyMap<string, number>,
  reason: "review" | "full",
) {
  for (const [threadId, count] of reads)
    await recordSecurityEvent({
      type: "koala.johnny.chat_read",
      userId: actor.userId,
      spaceId: actor.spaceId,
      metadata: { kind: "thread", threadId, reason, count },
    });
}

export function koalaJohnnyChatLink(webOrigin: string, chat: KoalaJohnnyReviewChat) {
  const path =
    chat.kind === "group" && chat.groupId
      ? `/app/g/${encodeURIComponent(chat.groupId)}`
      : chat.botId
        ? `/app/${encodeURIComponent(chat.botId)}${
            chat.kind === "personal" ? `?chat=${encodeURIComponent(chat.threadId)}` : ""
          }`
        : null;
  return path ? new URL(path, webOrigin).toString() : null;
}

export function koalaJohnnyChatLabel(chat: KoalaJohnnyReviewChat) {
  const agent = chat.botName ?? "un agente";
  if (chat.kind === "group") return `gruppo «${chat.groupName ?? "senza nome"}»`;
  if (chat.kind === "primary") return `chat principale di ${agent}`;
  const title = chat.title ? ` «${chat.title}»` : " senza titolo";
  return `chat privata${title} di ${chat.ownerName ?? "una persona"} con ${agent}`;
}

const ROME = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
function romeTime(date: Date) {
  return ROME.format(date).replace(",", "");
}

type Finding = {
  turnKey: string;
  runId: string | null;
  messageId: string | null;
  threadId: string;
  at: Date;
  signals: KoalaReviewSignal[];
  turn: KoalaJohnnyReviewTurn | null;
  request: string | null;
};

function findingLines(finding: Finding): string[] {
  const turn = finding.turn;
  return koalaReviewTurnLines({
    turn: finding.runId ? `turno ${finding.runId}` : `messaggio ${finding.messageId}`,
    at: romeTime(finding.at),
    signals: finding.signals,
    request: turn?.request ?? finding.request,
    steps: koalaReviewSteps(turn?.tools ?? []),
    replies: turn?.replies ?? [],
    error: turn?.status === "failed" ? turn.error : null,
  });
}

/** The ended turns and unanswered messages of the window that show a sign of a problem. */
async function findProblems(
  prisma: PrismaClient,
  actor: Actor,
  window: { from: Date; to: Date; messagesFrom: Date },
): Promise<{ findings: Finding[]; reads: Map<string, number> }> {
  const reads = new Map<string, number>();
  const read = (threadId: string) => reads.set(threadId, (reads.get(threadId) ?? 0) + 1);
  const runs = await koalaJohnnyReviewEndedRuns(
    prisma,
    actor.spaceId,
    { from: window.from, to: window.to },
    500,
  );
  const byKey = new Map<string, Finding>();
  for (const { id } of runs) {
    const turn = await koalaJohnnyReviewTurn(prisma, actor.spaceId, id);
    if (!turn) continue;
    read(turn.chat.threadId);
    byKey.set(id, {
      turnKey: id,
      runId: id,
      messageId: turn.requestMessageId,
      threadId: turn.chat.threadId,
      at: turn.endedAt ?? turn.createdAt,
      signals: koalaReviewSignals(turn),
      turn,
      request: turn.request,
    });
  }
  const skipAuthors = [
    actor.userId,
    ...(await koalaJohnnyReviewJohnnyAccounts(prisma, actor.spaceId)),
  ];
  const unansweredTo = new Date(window.to.getTime() - KOALA_REVIEW_UNANSWERED_AFTER_MS);
  const unanswered =
    unansweredTo > window.messagesFrom
      ? await koalaJohnnyReviewUnanswered(prisma, actor.spaceId, {
          from: window.messagesFrom,
          to: unansweredTo,
          skipAuthors,
        })
      : [];
  for (const message of unanswered) {
    read(message.threadId);
    const signal = { code: "unanswered" as const, detail: koalaReviewClip(message.text, 160) };
    const key = message.runId ?? `msg:${message.messageId}`;
    const known = byKey.get(key);
    byKey.set(
      key,
      known
        ? { ...known, signals: [...known.signals, signal] }
        : {
            turnKey: key,
            runId: message.runId,
            messageId: message.messageId,
            threadId: message.threadId,
            at: message.createdAt,
            signals: [signal],
            turn: null,
            request: message.text,
          },
    );
  }
  return { findings: [...byKey.values()].filter((finding) => finding.signals.length), reads };
}

/**
 * The daily report: the turns of the last hours (24 by default, never before the switch turned
 * on) with a sign of a problem, chat by chat, in short lines. Turns already handed to the
 * direction are left out; the report's rows are confirmed with reviewDelivered.
 */
export async function koalaJohnnyReviewDay(
  deps: Deps,
  actor: Actor,
  input: { hours?: number; checkId?: string; source?: "daily" | "script" } = {},
): Promise<KoalaJohnnyReviewReport> {
  const enabledAt = await requireKoalaJohnnyReviewer(deps, actor);
  const check = await koalaJohnnyReviewStart(deps.prisma, actor, {
    ...(input.checkId ? { checkId: input.checkId } : {}),
    source: input.source ?? "daily",
  });
  if (!check) throw notFound();
  // The database's clock, like the switch's stamp: the API's may be a little behind or ahead.
  const to = new Date(check.startedAt ?? Date.now());
  const since = new Date(to.getTime() - (input.hours ?? 24) * HOUR_MS);
  // The last 24 hours, or since the last check if it is more recent (never before the switch).
  const lastCovered = input.hours
    ? null
    : await koalaJohnnyReviewLastCovered(deps.prisma, actor.spaceId);
  const from = [enabledAt, lastCovered].reduce<Date>(
    (latest, date) => (date && date > latest ? date : latest),
    since,
  );
  try {
    // A message waits 10 minutes for its answer: the last check left those minutes to this one.
    const back = new Date(from.getTime() - KOALA_REVIEW_UNANSWERED_AFTER_MS);
    const messagesFrom = back > enabledAt ? back : enabledAt;
    const { findings, reads } = await findProblems(deps.prisma, actor, { from, to, messagesFrom });
    await logChatReads(actor, reads, "review");
    const delivered = await koalaJohnnyReviewDeliveredKeys(
      deps.prisma,
      actor.spaceId,
      findings.map((finding) => finding.turnKey),
    );
    const fresh = findings.filter((finding) => !delivered.has(finding.turnKey));
    const ids = await koalaJohnnyReviewRecord(
      deps.prisma,
      actor.spaceId,
      fresh.map((finding) => ({
        turnKey: finding.turnKey,
        runId: finding.runId,
        messageId: finding.messageId,
        threadId: finding.threadId,
        signals: [...new Set(finding.signals.map((signal) => signal.code))],
      })),
    );
    const report = await reportOf(deps, actor, {
      checkId: check.id,
      from,
      to,
      fresh,
      ids,
      chatsRead: reads.size,
    });
    await koalaJohnnyReviewCovered(deps.prisma, actor.spaceId, check.id, {
      from,
      to,
      chats: report.chats.length,
      turns: report.ids.length,
    });
    return report;
  } catch (error) {
    await koalaJohnnyReviewFinish(deps.prisma, actor.spaceId, check.id, false);
    throw error;
  }
}

async function reportOf(
  deps: Deps,
  actor: Actor,
  input: {
    checkId: string;
    from: Date;
    to: Date;
    fresh: Finding[];
    ids: ReadonlyMap<string, string>;
    chatsRead: number;
  },
): Promise<KoalaJohnnyReviewReport> {
  const byChat = new Map<string, Finding[]>();
  for (const finding of input.fresh)
    byChat.set(finding.threadId, [...(byChat.get(finding.threadId) ?? []), finding]);
  const head = `Rapporto di revisione del giorno · dal ${romeTime(input.from)} al ${romeTime(input.to)} · ${input.chatsRead} chat lette`;
  const lines = [
    input.fresh.length
      ? `${head} · ${byChat.size} con segnali, ${input.fresh.length} turni`
      : `${head} · nessun segnale`,
  ];
  const chats: KoalaJohnnyReviewReport["chats"] = [];
  const ids: string[] = [];
  let hidden = 0;
  for (const [threadId, list] of byChat) {
    const chat =
      list.find((finding) => finding.turn)?.turn?.chat ??
      (await koalaJohnnyReviewFindChat(deps.prisma, actor.spaceId, threadId));
    if (!chat) continue;
    const label = koalaJohnnyChatLabel(chat);
    const chatLink = koalaJohnnyChatLink(deps.env.webOrigin, chat);
    const summary = koalaReviewChatSummary(list.flatMap((finding) => finding.signals));
    const shown = list.slice(0, KOALA_REVIEW_TURNS_PER_CHAT);
    const turns = shown.map((finding) => ({
      id: input.ids.get(finding.turnKey) ?? "",
      turnKey: finding.turnKey,
      runId: finding.runId,
      at: finding.at.toISOString(),
      signals: [...new Set(finding.signals.map((signal) => signal.code))],
      lines: findingLines(finding),
    }));
    const block = [
      `== ${label} · ${chatLink ?? "senza link"} · id ${threadId}`,
      summary,
      ...turns.flatMap((turn) => turn.lines),
      ...(list.length > shown.length ? [`  … altri ${list.length - shown.length} turni`] : []),
    ].map((line) => koalaReviewClip(line, 400));
    // A report that would grow too long leaves the other chats for the next one.
    if (lines.length + block.length > KOALA_REVIEW_REPORT_MAX_LINES - 1) {
      hidden++;
      continue;
    }
    lines.push(...block);
    for (const finding of list) {
      const id = input.ids.get(finding.turnKey);
      if (id) ids.push(id);
    }
    chats.push({
      threadId,
      label,
      chatLink,
      summary,
      turns,
      moreTurns: list.length - shown.length,
    });
  }
  if (hidden) lines.push(`… altre ${hidden} chat con segnali: restano per il prossimo rapporto`);
  return {
    checkId: input.checkId,
    from: input.from.toISOString(),
    to: input.to.toISOString(),
    chats,
    ids,
    lines,
  };
}

export async function koalaJohnnyReviewConfirm(
  deps: Deps,
  actor: Actor,
  input: { ids: readonly string[]; checkId?: string; failed?: boolean },
): Promise<number> {
  await requireKoalaJohnnyReviewer(deps, actor);
  const marked = input.failed
    ? 0
    : await koalaJohnnyReviewMarkDelivered(deps.prisma, actor.spaceId, input.ids);
  if (input.checkId)
    await koalaJohnnyReviewFinish(deps.prisma, actor.spaceId, input.checkId, !input.failed);
  return marked;
}

/** The last messages of one chat of the space, with each turn's steps and errors. */
export async function koalaJohnnyReadChat(
  deps: Deps,
  actor: Actor,
  input: { chatId: string; last?: number },
): Promise<KoalaJohnnyChatRead> {
  await requireKoalaJohnnyReviewer(deps, actor);
  const chat = await koalaJohnnyReviewFindChat(deps.prisma, actor.spaceId, input.chatId);
  if (!chat) throw notFound();
  const messages = await koalaJohnnyReviewMessages(
    deps.prisma,
    actor.spaceId,
    chat,
    input.last ?? DEFAULT_READ,
  );
  await logChatReads(actor, new Map([[chat.threadId, messages.length]]), "full");
  return {
    chat: {
      threadId: chat.threadId,
      kind: chat.kind,
      label: koalaJohnnyChatLabel(chat),
      chatLink: koalaJohnnyChatLink(deps.env.webOrigin, chat),
    },
    messages: messages.map((message) => ({
      seq: message.seq,
      at: message.createdAt.toISOString(),
      role: message.role,
      who: message.who,
      text: message.text,
      runId: message.runId,
      runStatus: message.runStatus,
      runError: message.runStatus === "failed" ? message.runError : null,
      steps: koalaReviewSteps(message.tools),
    })),
  };
}
