import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { KoalaJohnnyCaseView } from "@rakazo/contracts";
import type { KoalaJohnnyCase } from "@rakazo/db";
import {
  IsolationError,
  KOALA_JOHNNY_CHECK_EVENT,
  KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS,
  KOALA_JOHNNY_READY,
  koalaJohnnyBridgeGone,
  koalaJohnnyBridgeSeen,
  koalaJohnnyCases,
  koalaJohnnyCloseCase,
  koalaJohnnyEnable,
  koalaJohnnyFollows,
  koalaJohnnyFollowWords,
  koalaJohnnyIsPerson,
  koalaJohnnyMarkPerson,
  koalaJohnnyOpenCase,
  koalaJohnnyReviewWaiting,
  koalaNewsPublish,
  recordAuditEvent,
  requireKoalaCompanyManager,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { koalaJohnnyStatusChanged } from "../koala-johnny-status.js";
import {
  koalaJohnnyAnswerIsQuiet,
  koalaJohnnyAnswerThroughItsCase,
  koalaJohnnyCaseTarget,
  koalaJohnnyChatTarget,
  koalaJohnnyWrite,
} from "../koala-johnny-write.js";
import type { RouterContext } from "./context.js";
import { koalaJohnnyReviewerHandlers } from "./koala-johnny-review.js";
import { koalaJohnnyStatusWriteHandlers } from "./koala-johnny-status.js";
import { HEARTBEAT, withHeartbeats } from "./shared.js";

/** The chat's address in the app: an agent's chat or a group. */
function chatLink(webOrigin: string, row: KoalaJohnnyCase) {
  const path = row.chatGroupId
    ? `/app/g/${encodeURIComponent(row.chatGroupId)}`
    : row.chatBotId
      ? `/app/${encodeURIComponent(row.chatBotId)}`
      : null;
  return path ? new URL(path, webOrigin).toString() : null;
}

function iso(value: Date | null) {
  return value ? new Date(value).toISOString() : null;
}

export function koalaJohnnyCaseView(webOrigin: string, row: KoalaJohnnyCase): KoalaJohnnyCaseView {
  return {
    id: row.id,
    spaceId: row.spaceId,
    // Koala fork, «Johnny segue questa chat»: for the direction a message of a followed chat reads
    // like a mention, with the chat named in `checked`.
    kind: row.kind === "follow" ? "mention" : row.kind,
    status: row.status,
    requestedByName: row.requestedByName,
    callerName: row.callerName,
    summary: row.summary,
    checked: row.checked,
    turnRunRef: row.turnRunRef,
    turnAt: iso(row.turnAt),
    turnError: row.turnError,
    chatLink: chatLink(webOrigin, row),
    createdAt: new Date(row.createdAt).toISOString(),
    deliveredAt: iso(row.deliveredAt),
  };
}

/** The bridge's presence is written at most this often while its stream is open. */
const BRIDGE_BEAT_MS = 10_000;
/**
 * Koala fork, ritocco del 22/11/2026: the bridge's stream beats every 5 seconds, and says so in
 * each beat. After a restart of the API the bridge noticed only after 45 seconds of silence (two
 * beats of 20 and a margin), and for that long a new message read «Johnny non è collegato». With
 * three beats of 5 it notices in 15. One small frame every 5 seconds on one stream, the bridge's:
 * the chats' own streams keep their 20.
 */
export const KOALA_JOHNNY_BRIDGE_HEARTBEAT_MS = 5_000;
const BRIDGE_HEARTBEAT = { type: "heartbeat" as const, everyMs: KOALA_JOHNNY_BRIDGE_HEARTBEAT_MS };

const JOHNNY_OFF = "Johnny is not turned on in this installation.";

/**
 * Koala fork, Johnny (20/11/2026): marking the company's support agent, the cases passed to the
 * direction as they happen, and the direction's answer. Owner and administrators only; the
 * database policies say the same for every row. The account that follows the cases, answers or
 * writes as Johnny is remembered as Johnny's: an agent never calls Johnny back from its messages.
 */
export function koalaJohnnyRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const view = (row: KoalaJohnnyCase) => koalaJohnnyCaseView(deps.env.webOrigin, row);
  // Koala fork, unione 20/11/2026: without Johnny turned on (KOALA_JOHNNY_ENABLED) there is no
  // Johnny in this installation: no agent to mark, no case to follow, no answer to write.
  const requireJohnnyOn = () => {
    if (deps.env.koalaJohnnyEnabled !== true)
      throw new ORPCError("NOT_FOUND", { message: JOHNNY_OFF });
  };
  return {
    koalaJohnny: {
      enable: authed.koalaJohnny.enable.handler(async ({ context, input }) => {
        requireJohnnyOn();
        await requireKoalaCompanyManager(deps.prisma, context.actor);
        await koalaJohnnyEnable(deps.prisma, context.actor, input.botId);
        return { ok: true as const };
      }),
      subscribe: authed.koalaJohnny.subscribe.handler(async function* ({ context }) {
        requireJohnnyOn();
        await requireKoalaCompanyManager(deps.prisma, context.actor);
        await koalaJohnnyMarkPerson(deps.prisma, context.actor);
        const reviewer = context.actor.userId === deps.env.koalaJohnnyReviewerUserId;
        const follow = deps.koalaJohnnyEvents;
        if (!follow) return;
        // Koala fork, lo stato di Johnny si vede (22/11/2026): while this stream is open the
        // company's chats know Johnny is connected. Every frame is a beat; the end clears it.
        const connection = randomUUID();
        const scope = { spaceId: context.actor.spaceId, userId: context.actor.userId };
        let beatAt = 0;
        const beat = async () => {
          if (Date.now() - beatAt < BRIDGE_BEAT_MS) return;
          beatAt = Date.now();
          await koalaJohnnyBridgeSeen(deps.prisma, scope, connection).catch((error: unknown) =>
            getLogger().error("koala johnny bridge presence", error),
          );
        };
        const events = withHeartbeats(
          context,
          (signal) => follow.follow(context.actor.spaceId, signal),
          undefined,
          KOALA_JOHNNY_BRIDGE_HEARTBEAT_MS,
        );
        try {
          for await (const event of events) {
            await beat();
            if (event === HEARTBEAT) {
              yield BRIDGE_HEARTBEAT;
              continue;
            }
            // Koala fork, Johnny revisore: a check of the chats asked now, for Johnny's account.
            if (event === KOALA_JOHNNY_READY || event.startsWith(KOALA_JOHNNY_CHECK_EVENT)) {
              const checkId =
                event === KOALA_JOHNNY_READY
                  ? undefined
                  : event.slice(KOALA_JOHNNY_CHECK_EVENT.length);
              for (const check of reviewer
                ? await koalaJohnnyReviewWaiting(deps.prisma, context.actor.spaceId, checkId)
                : [])
                yield {
                  type: "review" as const,
                  review: {
                    id: check.id,
                    source: check.source,
                    requestedAt: new Date(check.requestedAt).toISOString(),
                  },
                };
              if (event !== KOALA_JOHNNY_READY) continue;
            }
            // Listening first, then the open cases: none falls between the two.
            const rows =
              event === KOALA_JOHNNY_READY
                ? await koalaJohnnyCases(deps.prisma, { openOnly: true })
                : await koalaJohnnyCases(deps.prisma, { id: event });
            for (const row of rows) {
              if (row.kind !== "follow") {
                yield { type: "case" as const, case: view(row) };
                continue;
              }
              // Koala fork, «Johnny segue questa chat» (22/11/2026): what one person writes within
              // the window is one case, handed over when the window closes. The stream stays alive
              // meanwhile.
              const due =
                new Date(row.createdAt).getTime() + KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS * 1_000;
              while (Date.now() < due) {
                await new Promise((resolve) =>
                  setTimeout(resolve, Math.min(5_000, due - Date.now())),
                );
                await beat();
                yield BRIDGE_HEARTBEAT;
              }
              const summary = await koalaJohnnyFollowWords(deps.prisma, row).catch(
                () => row.summary,
              );
              yield { type: "case" as const, case: view({ ...row, summary }) };
            }
          }
        } finally {
          await koalaJohnnyBridgeGone(deps.prisma, scope, connection).catch((error: unknown) =>
            getLogger().error("koala johnny bridge presence", error),
          );
        }
      }),
      answer: authed.koalaJohnny.answer.handler(async ({ context, input }) => {
        requireJohnnyOn();
        const actor = context.actor;
        await requireKoalaCompanyManager(deps.prisma, actor);
        await koalaJohnnyMarkPerson(deps.prisma, actor);
        const chat = await koalaJohnnyOpenCase(deps.prisma, actor, input.id);
        // Collaudo 21/11/2026: a person's private chat stays closed to Johnny; the answer goes
        // through the open case instead (decision of the direction).
        const target = await koalaJohnnyCaseTarget(deps, actor, chat).catch((error: unknown) => {
          if (error instanceof IsolationError && chat.chatBotId && !chat.chatGroupId) return null;
          throw error;
        });
        if (!target) {
          const answered = await koalaJohnnyAnswerThroughItsCase(deps, actor, input.id, input.text);
          // Koala fork, lo stato di Johnny si vede: the answer is in the chat, the line goes away.
          await koalaJohnnyStatusChanged(deps, actor.spaceId, input.id);
          return { ok: true as const, messageId: answered.messageId, woke: answered.woke };
        }
        const written = await koalaJohnnyWrite(
          deps,
          actor,
          target,
          input.text,
          `koala-johnny-answer:${input.id}`,
          // 21/11/2026: in a group the answer wakes nobody, unless an agent opened the case.
          { quiet: koalaJohnnyAnswerIsQuiet(chat) },
        );
        await koalaJohnnyCloseCase(deps.prisma, actor, {
          id: input.id,
          text: input.text,
          messageId: written.messageId,
        });
        await koalaJohnnyStatusChanged(deps, actor.spaceId, input.id);
        return { ok: true as const, messageId: written.messageId, woke: written.woke };
      }),
      write: authed.koalaJohnny.write.handler(async ({ context, input }) => {
        requireJohnnyOn();
        const actor = context.actor;
        await requireKoalaCompanyManager(deps.prisma, actor);
        await koalaJohnnyMarkPerson(deps.prisma, actor);
        const target = await koalaJohnnyChatTarget(deps, actor, input.chatId);
        const written = await koalaJohnnyWrite(
          deps,
          actor,
          target,
          input.text,
          `koala-johnny-write:${randomUUID()}`,
          // Koala fork, «Johnny segue questa chat»: there Johnny's words wake no agent.
          {
            quiet:
              input.quiet === true ||
              (await koalaJohnnyFollows(deps.prisma, actor.spaceId, target.threadId).catch(
                () => false,
              )),
          },
        );
        return { ok: true as const, ...written };
      }),
      // Koala fork, Johnny revisore (21/11/2026): reading chats, only with the space's switch on.
      ...koalaJohnnyReviewerHandlers(ctx),
      // Koala fork, lo stato di Johnny si vede (22/11/2026): hand-over confirmed, direction's note.
      ...koalaJohnnyStatusWriteHandlers(ctx),
      /**
       * Koala fork, bacheca «Novità» (21/11/2026): Johnny's account writes an entry of the board.
       * Only an account already acting as Johnny in this company (it followed the cases or wrote
       * as Johnny): this procedure never makes anyone Johnny. The database checks the same.
       */
      publishNews: authed.koalaJohnny.publishNews.handler(async ({ context, input }) => {
        requireJohnnyOn();
        const actor = context.actor;
        await requireKoalaCompanyManager(deps.prisma, actor);
        if (!(await koalaJohnnyIsPerson(deps.prisma, actor)))
          throw new ORPCError("FORBIDDEN", {
            message: "Only Johnny's account writes the board.",
          });
        const written = await koalaNewsPublish(deps.prisma, input, {
          kind: "johnny",
          userId: actor.userId,
        });
        await recordAuditEvent({
          action: written.created ? "koala.news.published" : "koala.news.updated",
          actor: { type: "user", id: actor.userId },
          spaceId: actor.spaceId,
          target: { type: "koala_news", id: written.id },
          metadata: { key: input.key, by: "johnny" },
        });
        return { ok: true as const, ...written };
      }),
    },
  };
}
