import { randomUUID } from "node:crypto";
import { redactSecrets, WakeLatch } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem, runAsTenant } from "@secondfire/db";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import * as z from "zod";
import { chatContent } from "../chat/content.js";
import type { ChatDependencies } from "../chat/http.js";
import { chatRequest, found, parseBody, resourceId, uuid } from "../chat/http.js";
import { visibleRoom } from "../chat/rooms.js";
import type { PilotActor } from "../data-levels.js";
import { PilotPermissionError } from "../data-levels.js";
import { isJohnnyAccount } from "../runtime.js";
import type { JohnnyCase, JohnnyEvents } from "./cases.js";
import {
  answerCase,
  caseRequesterCanRead,
  changed,
  postNative,
  readCases,
  targetOf,
} from "./cases.js";
import { johnnyHeartbeat, johnnyPresenceTtl } from "./protocol.js";
import {
  followedTarget,
  markReview,
  readReviewChat,
  requireReviewer,
  reviewDay,
} from "./review.js";

import { stageJohnnyTurn } from "./wake.js";

type Dependencies = ChatDependencies & {
  events: JohnnyEvents;
  wakeJohnnyRun: (id: string) => Promise<void>;
};
const rpcPath = "/rpc/secondfireJohnny";
const bridgeScope = "Johnny bridge operations scoped to the authenticated space";

async function bridgeAuthorized(prisma: PrismaClient, actor: PilotActor) {
  if (!isJohnnyAccount(actor.userId)) return false;
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_insider(${actor.spaceId}) AND NOT secondfire_pilot_manages(${actor.spaceId}) AS allowed
    `;
    return row?.allowed === true;
  });
}
const reply = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .refine((value) => !value.includes("\u0000"));
const cleanNote = (note: string) =>
  [
    ...note
      .replace(/[\p{Cc}\p{Cf}\s]/gu, " ")
      .replace(/ +/g, " ")
      .trim(),
  ]
    .slice(0, 80)
    .join("");

type Pulse = { checkId: string; requestedAt: Date; source: "button" | "mention" };
async function pendingReview(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<Pulse[]>`
    SELECT check_id AS "checkId", requested_at AS "requestedAt", check_source AS source
    FROM secondfire_johnny_settings WHERE space_id = ${actor.spaceId} AND review_enabled
      AND check_state = 'running' AND requested_at > statement_timestamp() - interval '15 minutes'
  `;
  return row;
}

async function caseFrame(prisma: PrismaClient, actor: PilotActor, row: JohnnyCase, origin: string) {
  const target = targetOf(row);
  if (!(await caseRequesterCanRead(prisma, actor, row))) return;
  const summary = await chatContent(prisma, actor).open(
    "koala_johnny_cases",
    row.id,
    actor.spaceId,
    row.body,
  );
  const title =
    target.kind === "room"
      ? (await visibleRoom(prisma, target.id).catch(() => undefined))?.name
      : undefined;
  const native =
    target.kind === "native" &&
    (await prisma.thread.findFirst({
      where: { id: target.id },
      select: { botId: true, groupId: true },
    }));
  const link =
    target.kind === "room"
      ? `/app/x/secondfire-officina?tavolo=${target.id}`
      : native &&
        (native.groupId
          ? `/app/g/${native.groupId}`
          : native.botId
            ? `/app/${native.botId}`
            : null);
  const bot =
    row.callerBotId &&
    (await prisma.bot.findFirst({
      where: { id: row.callerBotId, spaceId: actor.spaceId },
      select: { name: true },
    }));
  return {
    type: "case",
    case: {
      id: row.id,
      spaceId: actor.spaceId,
      kind: row.kind === "follow" ? "mention" : row.kind,
      status: "open",
      requestedByName: row.requesterName,
      summary,
      checked: title ?? "chat Secondfire",
      callerName: bot ? bot.name : null,
      turnRunRef: null,
      turnAt: null,
      turnError: null,
      chatLink: link ? new URL(link, origin).href : null,
      createdAt: row.createdAt.toISOString(),
      deliveredAt: row.deliveredAt?.toISOString() ?? null,
    },
  };
}

async function writePresence(prisma: PrismaClient, actor: PilotActor, id: string) {
  await prisma.$executeRaw`
    INSERT INTO secondfire_johnny_connections (id, space_id, user_id, expires_at)
    VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId},
      statement_timestamp() + ${johnnyPresenceTtl} * interval '1 millisecond')
    ON CONFLICT (id) DO UPDATE SET expires_at = EXCLUDED.expires_at
  `;
}

function subscribe(c: Context, actor: PilotActor, deps: Dependencies) {
  const { prisma, events } = deps;
  const beat = { type: "heartbeat", everyMs: johnnyHeartbeat };
  return streamSSE(c, async (stream) => {
    const id = randomUUID();
    const abort = new AbortController();
    stream.onAbort(() => abort.abort());
    const latch = new WakeLatch();
    let pending = true;
    const listen = (async () => {
      for await (const kind of events.followSpaceChanges?.(actor.spaceId, abort.signal) ?? []) {
        if (kind !== "johnny") continue;
        pending = true;
        latch.wake();
      }
    })();
    void listen.catch(() => abort.abort());
    const write = (value: object) =>
      stream.writeSSE({
        event: "message",
        data: JSON.stringify({ json: value }),
      });
    let lastBeat = 0;
    try {
      while (!abort.signal.aborted) {
        const now = Date.now();
        if (now >= lastBeat + johnnyHeartbeat) {
          const user = await deps.sessionUser(c.req.raw);
          if (user?.id !== actor.userId || !(await bridgeAuthorized(prisma, actor))) break;
          await runAsSystem(bridgeScope, () => writePresence(prisma, actor, id));
          if (lastBeat === 0) await changed(events, actor);
          lastBeat = now;
          await write(beat);
        }
        if (pending) {
          pending = false;
          if (!(await bridgeAuthorized(prisma, actor))) break;
          const frames = await runAsSystem(bridgeScope, async () => {
            const rows = await readCases(prisma, actor);
            const review = await pendingReview(prisma, actor);
            return [
              ...(review
                ? [
                    {
                      type: "review",
                      review: {
                        id: review.checkId,
                        source: review.source,
                        requestedAt: review.requestedAt.toISOString(),
                      },
                    },
                  ]
                : []),
              ...(
                await Promise.all(rows.map((row) => caseFrame(prisma, actor, row, deps.origin)))
              ).filter(Boolean),
            ];
          });
          for (const frame of frames) if (frame) await write(frame);
        }
        await latch.wait(Math.max(0, lastBeat + johnnyHeartbeat - Date.now()), abort.signal);
      }
    } finally {
      abort.abort();
      await listen.catch(() => undefined);
      await runAsSystem(
        bridgeScope,
        () =>
          prisma.$executeRaw`DELETE FROM secondfire_johnny_connections
          WHERE space_id = ${actor.spaceId} AND user_id = ${actor.userId}
            AND (id = ${id}::uuid OR expires_at <= statement_timestamp())`,
      );
      await changed(events, actor);
    }
  });
}

export function mountJohnnyBridge(app: Hono, deps: Dependencies) {
  const { prisma, events } = deps;
  const member = chatRequest(deps, "bridge");
  const bridge = (handler: (c: Context, actor: PilotActor) => Promise<Response> | Response) =>
    member(async (c, actor) => {
      if (!(await bridgeAuthorized(prisma, actor))) found(undefined);
      return runAsSystem(bridgeScope, () => handler(c, actor));
    });
  async function requireCase(actor: PilotActor, id: string) {
    const row = found((await readCases(prisma, actor, id))[0]);
    if (!(await caseRequesterCanRead(prisma, actor, row))) found(undefined);
  }
  const remote = <T>(
    name: string,
    schema: z.ZodType<T>,
    handler: (actor: PilotActor, input: T) => unknown | Promise<unknown>,
  ) =>
    app.post(
      `${rpcPath}/${name}`,
      bridge(async (c, actor) =>
        c.json({
          json: await handler(actor, (await parseBody(c, z.object({ json: schema }))).json),
        }),
      ),
    );
  app.use(`${rpcPath}/*`, bodyLimit({ maxSize: 64_000 }));
  app.post(
    `${rpcPath}/subscribe`,
    bridge((c, actor) => subscribe(c, actor, deps)),
  );
  remote("answer", z.object({ id: uuid, text: reply }), (actor, { id, text }) =>
    answerCase(deps, actor, id, text),
  );
  remote("delivered", z.object({ id: uuid }), async (actor, { id }) => {
    await requireCase(actor, id);
    const [row] = await prisma.$queryRaw<{ deliveredAt: Date }[]>`
      UPDATE secondfire_johnny_cases SET delivered_at = COALESCE(delivered_at, statement_timestamp())
      WHERE space_id = ${actor.spaceId} AND id = ${id}::uuid AND closed_at IS NULL RETURNING delivered_at AS "deliveredAt"
    `;
    const delivery = found(row);
    await changed(events, actor);
    return { ok: true, deliveredAt: delivery.deliveredAt.toISOString() };
  });
  remote(
    "note",
    z.object({ id: uuid, note: z.string().trim().min(1).max(400) }),
    async (actor, { id, note }) => {
      const text = cleanNote(note);
      if (!text) throw new PilotPermissionError("BAD_REQUEST", "Scrivi una nota.");
      await requireCase(actor, id);
      const updated = await prisma.$executeRaw`
      UPDATE secondfire_johnny_cases SET note = ${text}, note_at = statement_timestamp()
      WHERE space_id = ${actor.spaceId} AND id = ${id}::uuid AND closed_at IS NULL AND delivered_at IS NOT NULL
    `;
      if (!updated) found(undefined);
      await changed(events, actor);
      return { ok: true, note: text };
    },
  );
  remote("settle", z.object({ id: uuid }), async (actor, { id }) => {
    await requireCase(actor, id);
    const updated = await prisma.$executeRaw`
      UPDATE secondfire_johnny_cases SET closed_at = COALESCE(closed_at, statement_timestamp())
      WHERE space_id = ${actor.spaceId} AND id = ${id}::uuid
    `;
    if (!updated) found(undefined);
    await changed(events, actor);
    return { ok: true };
  });
  remote(
    "readChat",
    z.object({ chatId: resourceId, last: z.number().int().min(1).max(200).default(30) }),
    (actor, { chatId, last }) => readReviewChat(prisma, actor, chatId, last),
  );
  remote(
    "reviewDay",
    z.object({ hours: z.number().int().min(1).max(72).default(24), checkId: uuid.optional() }),
    async (actor, { hours, checkId }) => {
      await requireReviewer(prisma, actor);
      if (checkId && (await pendingReview(prisma, actor))?.checkId !== checkId) found(undefined);
      return reviewDay(prisma, actor, hours, checkId);
    },
  );
  remote(
    "reviewDelivered",
    z.object({
      ids: z.array(resourceId).max(1000),
      checkId: uuid.optional(),
      failed: z.boolean().optional(),
    }),
    async (actor, { ids, checkId, failed }) => {
      await requireReviewer(prisma, actor);
      const marked = await prisma.$transaction(async (tx) => {
        if (checkId)
          await tx.$executeRaw`
          UPDATE secondfire_johnny_settings SET check_state = ${failed ? "failed" : "done"}
          WHERE space_id = ${actor.spaceId} AND check_id = ${checkId}::uuid AND check_state = 'running'
        `;
        return failed ? 0 : markReview(tx, actor, ids);
      });
      await changed(events, actor);
      return { ok: true, marked };
    },
  );
  remote(
    "write",
    z.object({ chatId: resourceId, text: reply, quiet: z.boolean().optional() }),
    async (actor, { chatId, text, quiet }) => {
      const body = redactSecrets(text, []);
      const result = await prisma.$transaction(async (tx) => {
        const target = await followedTarget(tx, actor, chatId);
        if (target.kind === "native") {
          const posted = await postNative(tx, actor, {
            threadId: target.id,
            text: body,
            author: { id: actor.userId, name: "Johnny" },
            stage: quiet
              ? undefined
              : (messageId) =>
                  stageJohnnyTurn(tx, prisma, {
                    spaceId: actor.spaceId,
                    threadId: target.id,
                    text: body,
                    messageId,
                  }),
          });
          return {
            messageId: posted.message.id,
            seq: posted.eventSeq,
            threadId: target.id,
            runId: posted.runId,
          };
        }
        const id = randomUUID();
        const sealed = await chatContent(prisma, actor).seal(
          "koala_pilot_chat_messages",
          id,
          target.id,
          body,
        );
        await tx.$executeRaw`
          INSERT INTO secondfire_pilot_chat_messages (id, chat_id, author_id, author_name, body)
          VALUES (${id}::uuid, ${target.id}::uuid, ${actor.userId}, 'Johnny', ${sealed})
        `;
        return { messageId: id };
      });
      if (result.threadId !== undefined) await events.notify(result.threadId, result.seq);
      if (result.runId) await deps.wakeJohnnyRun(result.runId);
      await changed(events, actor);
      return { ok: true, messageId: result.messageId, woke: Boolean(result.runId) };
    },
  );
}
