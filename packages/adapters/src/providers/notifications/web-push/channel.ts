import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type {
  AdapterContext,
  BackgroundJob,
  JobPublisher,
  NotificationMessage,
} from "@secondfire/adapter-kit";
// SECONDFIRE: reversing-marks
import {
  approvalCardExpires,
  ClientError,
  readablePreview,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  unattendedApprovalExpireAfterMs,
} from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { readMessageBlocks, runAsSystem } from "@secondfire/db";
import { webPushCopy } from "@secondfire/i18n/web-push";
import type { PushSubscription } from "web-push";
import { advisoryLock } from "../../../locks/advisory-lock.js";
import { webAlert } from "../../../notifications/secondfire-web-alert.js";
import { credentialDigest } from "../../../secrets/credential-digest.js";
import type { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { allowedEndpoint, postPush, vapid, warnPush } from "./transport.js";

type Device = { id: string; revision: string; ciphertext: string; locale: string | null };
type Action =
  | { action: "status"; endpoint?: string }
  | { action: "test" | "disable"; endpoint: string }
  | ({ action: "enable" } & PushSubscription);
type Details = {
  userId: string;
  spaceId: string;
  threadId: string;
  botId: string;
  groupId?: string;
  externalConversationId?: string;
  badge?: number;
  sound: boolean;
  notice: Notice;
};
type Delivery = {
  device: string;
  revision: string;
  details: Details;
  expires: Date;
  attempt: number;
};
function backup(id: string, availableAt: Date): BackgroundJob {
  return {
    name: "web.push",
    payload: { id },
    replaceKey: `web.push:${id}`,
    availableAt,
    maxAttempts: 3,
  };
}

type Notice = {
  kind: "question" | "approval" | "completion";
  messageId: string;
  call?: string;
  deadline?: number;
};

export function pendingNotice(row: { id: string; blocks: unknown }): Notice | undefined {
  for (const block of readMessageBlocks(row).blocks) {
    if (block.kind === "phone_call" && block.status !== "ended" && block.question)
      return {
        kind: "question",
        messageId: row.id,
        call: credentialDigest(`${block.callId}:${block.question}`),
      };
    if (
      (block.kind === "ask" || block.kind === "tool_question" || block.kind === "mcp_approval") &&
      block.status === "pending"
    )
      return {
        kind:
          block.kind === "mcp_approval" ||
          (block.kind === "ask" && (block.approvalEffectId || block.computerProposal))
            ? "approval"
            : "question",
        messageId: row.id,
        deadline:
          block.kind === "tool_question"
            ? Date.parse(block.expiresAt)
            : block.kind === "ask"
              ? (block.secondfireGate?.expiresAt ?? block.engineExpiresAt)
              : undefined,
      };
  }
}

// A web push here is one line: the warning and the name share it.
function warnedTitle(title: string) {
  const { title: shown, body } = readablePreview({ title, body: "" });
  return [body, shown].filter(Boolean).join(" · ");
}

export function webPayload<
  T extends Pick<
    NotificationMessage,
    "sender" | "botId" | "threadId" | "groupId" | "externalConversationId" | "badge"
  >,
>(
  message: T,
  notice: Notice,
  locale: string | null,
  spaceId: string,
  sound: boolean,
  previews = true,
) {
  const copy = webPushCopy(locale);
  const name = message.sender?.name.trim().slice(0, 100) || "Bot";
  const path = message.externalConversationId
    ? "/app/c/" +
      encodeURIComponent(message.externalConversationId) +
      "?space=" +
      encodeURIComponent(spaceId)
    : message.groupId
      ? `/app/g/${encodeURIComponent(message.groupId)}`
      : `/app/${encodeURIComponent(message.botId)}`;
  return {
    // SECONDFIRE: reversing-marks
    title: previews ? warnedTitle(copy[notice.kind].replace("{bot}", () => name)) : copy.hidden,
    path,
    badge: message.badge,
    silent: !sound,
    tag: credentialDigest(
      [spaceId, message.threadId, notice.messageId, notice.kind, notice.call].join(":"),
    ).slice(0, 32),
  };
}

export class WebPushChannel {
  constructor(
    private prisma: PrismaClient,
    private encryption: EncryptedSecretStore,
    private keys: NonNullable<ReturnType<typeof vapid>>,
    private post = postPush,
  ) {}

  private devices(userId: string, spaceId: string, sessionId?: string) {
    return runAsSystem(
      "read active web push subscriptions",
      () => this.prisma.$queryRaw<Device[]>`
      SELECT d.id,d.revision,d.ciphertext,u.locale FROM pilot_web_push_devices d
      JOIN "session" s ON s.id=d."sessionId" AND s."userId"=d."userId"
      JOIN "user" u ON u.id=s."userId"
      JOIN space_members m ON m."userId"=u.id AND m."spaceId"=${spaceId}
      WHERE u.id=${userId} AND u."deactivatedAt" IS NULL AND s."expiresAt">CURRENT_TIMESTAMP
      AND (${sessionId ?? null}::text IS NULL OR s.id=${sessionId ?? null})`,
    );
  }

  async has(userId: string, spaceId: string) {
    return (await this.devices(userId, spaceId)).length > 0;
  }

  async manage(
    {
      actor: { userId, spaceId },
      sessionId,
    }: { actor: { userId: string; spaceId: string }; sessionId?: string },
    input: Action,
  ) {
    if (!sessionId) throw new ClientError("UNAUTHORIZED", "Sign in again.");
    const publicKey = this.keys.publicKey;
    if (!input.endpoint) return { publicKey, active: false };
    if (!allowedEndpoint(input.endpoint))
      throw new ClientError("BAD_REQUEST", "Invalid push destination.");
    const id = credentialDigest(input.endpoint);
    if (input.action === "enable") {
      const sealed = await this.encryption.put(
        JSON.stringify({ endpoint: input.endpoint, keys: input.keys }),
        {
          operationId: "push.register",
          traceId: "push.register",
          userId,
          spaceId,
          signal: new AbortController().signal,
        },
        { recordId: `web-push:${id}` },
      );
      await runAsSystem("assign web push subscription", () =>
        this.prisma.$transaction(async (tx) => {
          await advisoryLock(tx, "web-push", id, "joined");
          await advisoryLock(tx, "push-user", userId, "joined");
          const sessions = await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM "session" WHERE id=${sessionId} AND "userId"=${userId} AND "expiresAt">CURRENT_TIMESTAMP FOR UPDATE`;
          if (!sessions.length) throw new ClientError("UNAUTHORIZED", "Sign in again.");
          const owned = await tx.$queryRaw<
            { id: string }[]
          >`SELECT d.id FROM pilot_web_push_devices d
        JOIN "session" s ON s.id=d."sessionId" AND s."userId"=d."userId" WHERE d.id=${id} AND d."userId"<>${userId} AND s."expiresAt">CURRENT_TIMESTAMP FOR UPDATE OF d`;
          if (owned.length)
            throw new ClientError("CONFLICT", "This browser is already registered.");
          await tx.$executeRaw`DELETE FROM pilot_web_push_devices WHERE id=${id} OR "sessionId"=${sessionId}`;
          await tx.$executeRaw`INSERT INTO pilot_web_push_devices (id,"userId","sessionId",ciphertext,revision) VALUES (${id},${userId},${sessionId},${sealed.ciphertext},${randomUUID()})`;
          await tx.$executeRaw`DELETE FROM pilot_web_push_devices WHERE id IN (SELECT id FROM pilot_web_push_devices WHERE "userId"=${userId} ORDER BY registered DESC OFFSET 10)`;
        }),
      );
    }
    if (input.action === "disable") {
      await runAsSystem(
        "disable web push",
        () =>
          this.prisma
            .$executeRaw`DELETE FROM pilot_web_push_devices WHERE id=${id} AND "sessionId"=${sessionId} AND "userId"=${userId}`,
      );
      return { publicKey, active: false };
    }
    const device = (await this.devices(userId, spaceId, sessionId)).find((d) => d.id === id);
    if (input.action !== "test" || !device) return { publicKey, active: !!device };
    const result = await this.send(
      device,
      {
        title: webPushCopy(device.locale).test,
        path: "/app",
        tag: randomUUID().replaceAll("-", ""),
        silent: false,
      },
      false,
      async () => true,
      userId,
      spaceId,
    );
    return { publicKey, active: result !== "gone", sent: result === "sent" };
  }

  private async send(
    device: Device,
    payload: Parameters<typeof postPush>[2],
    urgent: boolean,
    fresh: () => Promise<boolean>,
    userId: string,
    spaceId: string,
    expires?: number,
  ) {
    const { id, revision } = device;
    let subscription: PushSubscription;
    try {
      subscription = JSON.parse(
        await this.encryption.load(device.ciphertext, `web-push:${id}`),
      ) as PushSubscription;
    } catch {
      warnPush("browser", "subscription");
      return "failed" as const;
    }
    const result = await this.post(
      subscription,
      this.keys,
      payload,
      urgent,
      async () =>
        (await fresh()) &&
        (await this.devices(userId, spaceId)).some((d) => d.id === id && d.revision === revision),
      undefined,
      expires,
    );
    if (result === "gone")
      await runAsSystem(
        "expire a web push subscription",
        () =>
          this.prisma
            .$executeRaw`DELETE FROM pilot_web_push_devices WHERE id=${id} AND revision=${revision}`,
      );
    return result;
  }

  async endSession(tx: Prisma.TransactionClient, userId: string, sessionId: string, next?: string) {
    if (
      next &&
      (await tx.session.findFirst({
        where: { id: next, userId, expiresAt: { gt: new Date() } },
        select: { id: true },
      }))
    ) {
      await tx.$executeRaw`UPDATE pilot_web_push_devices SET "sessionId"=${next} WHERE "userId"=${userId} AND "sessionId"=${sessionId}`;
    } else
      await tx.$executeRaw`DELETE FROM pilot_web_push_devices WHERE "userId"=${userId} AND "sessionId"=${sessionId}`;
  }

  private async read(
    { threadId, spaceId, userId }: Pick<Details, "threadId" | "spaceId" | "userId">,
    id: string | undefined,
    completion: boolean,
    callId?: string,
    includeRead = false,
  ) {
    const row = await this.prisma.message.findFirst({
      where: {
        id,
        threadId,
        thread: { spaceId },
        role: "bot",
        clientNonce: callId ? `phone-call:${callId}` : undefined,
      },
      orderBy: { seq: "desc" },
      select: {
        id: true,
        blocks: true,
        seq: true,
        createdAt: true,
        runId: true,
        thread: { select: { reads: { where: { userId }, select: { lastReadSeq: true } } } },
      },
    });
    if (!row) return;
    const notice: Notice | undefined = completion
      ? { kind: "completion", messageId: row.id }
      : pendingNotice(row);
    if (
      !notice ||
      (!includeRead && !notice.call && (row.thread.reads[0]?.lastReadSeq ?? -1) >= row.seq)
    )
      return;
    if (notice.kind === "approval" && !notice.deadline) {
      const proposal = readMessageBlocks(row).blocks.some(
        (b) => b.kind === "ask" && b.computerProposal,
      );
      const run =
        row.runId &&
        (await this.prisma.run.findUnique({ where: { id: row.runId }, select: { trigger: true } }));
      if (proposal) notice.deadline = row.createdAt.getTime() + SECONDFIRE_FREEFALL_EXPIRY_MS;
      else if (run && approvalCardExpires(run.trigger))
        notice.deadline = row.createdAt.getTime() + unattendedApprovalExpireAfterMs();
    }
    return notice;
  }

  private async fresh(details: Details, includeRead = false) {
    const { notice } = details;
    const live = await this.read(
      details,
      notice.messageId,
      notice.kind === "completion",
      undefined,
      includeRead,
    );
    return (
      !!live &&
      live.kind === notice.kind &&
      live.call === notice.call &&
      (!live.deadline || live.deadline > Date.now())
    );
  }

  async open(id: string, userId: string, sessionId?: string) {
    if (!sessionId) return false;
    return runAsSystem("verify an incoming web notification", async () => {
      const [row] = await this.prisma.$queryRaw<
        Delivery[]
      >`SELECT r.details FROM pilot_web_push_deliveries r JOIN pilot_web_push_devices d ON d.id=r.device
        JOIN "session" s ON s.id=d."sessionId" AND s."userId"=d."userId"
        JOIN space_members m ON m."spaceId"=r.space_id AND m."userId"=s."userId"
        WHERE r.id=${id} AND r.expires>CURRENT_TIMESTAMP AND s.id=${sessionId} AND s."userId"=${userId} AND s."expiresAt">CURRENT_TIMESTAMP`;
      return !!row && this.fresh(row.details, true);
    });
  }

  /** `previews` is read at each send, so a retry never shows a name that was turned off since. */
  async attempt(id: string, jobs?: JobPublisher, previews = true) {
    return runAsSystem("attempt a web notification", async () => {
      const [row] = await this.prisma.$queryRaw<
        Delivery[]
      >`UPDATE pilot_web_push_deliveries SET attempt=attempt+1,due=clock_timestamp()+interval '15 seconds'
        WHERE id=${id} AND NOT finished AND due<=clock_timestamp() AND expires>clock_timestamp() AND attempt<3 RETURNING *`;
      if (!row) return false;
      const { details, expires } = row;
      const { userId, spaceId, botId, notice, sound } = details;
      const device = (await this.devices(userId, spaceId)).find(
        (d) => d.id === row.device && d.revision === row.revision,
      );
      const bot = await this.prisma.bot.findFirst({
        where: { id: botId, spaceId },
        select: { name: true },
      });
      if (!device || !bot) return false;
      const urgent = notice.kind !== "completion";
      const payload = webPayload(
        { ...details, sender: { botId, name: bot.name } },
        notice,
        device.locale,
        spaceId,
        sound,
        previews,
      );
      const result = await this.send(
        device,
        { ...payload, ...(urgent ? { check: id, closed: webPushCopy(device.locale).closed } : {}) },
        urgent,
        () => this.fresh(details),
        userId,
        spaceId,
        expires.getTime(),
      ).catch(() => {
        warnPush("browser", "subscription");
        return "failed" as const;
      });
      const due =
        typeof result === "object"
          ? Math.max(Date.now() + (row.attempt === 1 ? 5000 : 30000), result.retryAt)
          : Infinity;
      if (jobs && row.attempt < 3 && due < expires.getTime()) {
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`UPDATE pilot_web_push_deliveries SET due=${new Date(due)} WHERE id=${id}`;
          await jobs.enqueueIn(tx, backup(id, new Date(due)));
        });
      } else {
        await this.prisma
          .$executeRaw`UPDATE pilot_web_push_deliveries SET finished=true WHERE id=${id}`;
        await jobs?.cancel(`web.push:${id}`);
      }
      return result === "sent";
    });
  }

  async deliver(
    message: NotificationMessage,
    context: AdapterContext,
    sound: boolean,
    jobs?: JobPublisher,
    previews = true,
  ): Promise<"delivered" | "undeliverable"> {
    const { userId, spaceId, operationId } = context;
    const completion = message.kind === "completion";
    const callId =
      message.kind === "help" && operationId.startsWith("phone-call-question:")
        ? context.traceId
        : undefined;
    if (!webAlert(message) && !callId) return "undeliverable";
    const devices = await this.devices(userId, spaceId);
    if (!devices.length) return "undeliverable";
    const { threadId, botId, groupId, externalConversationId, badge } = message;
    const notice = await runAsSystem("identify the web notification", () =>
      this.read(
        { threadId, spaceId, userId },
        message.webMessageId ?? message.messageId,
        completion,
        callId,
      ),
    );
    if (!notice) return "undeliverable";
    const expires = new Date(
      Math.min(Date.now() + (completion ? 3600 : 14400) * 1000, notice.deadline ?? Infinity),
    );
    if (!(expires.getTime() > Date.now())) return "undeliverable";
    const details: Details = {
      userId,
      spaceId,
      threadId,
      botId,
      groupId,
      externalConversationId,
      badge,
      sound,
      notice,
    };
    const ids = await runAsSystem("reserve one web notification per device", () =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`DELETE FROM pilot_web_push_deliveries WHERE expires<CURRENT_TIMESTAMP`;
        const pending: string[] = [];
        for (const device of devices) {
          const id = credentialDigest(
            JSON.stringify([device.revision, notice.messageId, notice.kind, notice.call]),
          );
          if (
            !(await tx.$executeRaw`INSERT INTO pilot_web_push_deliveries (id,device,revision,space_id,details,expires)
        SELECT ${id},id,revision,${spaceId},${JSON.stringify(details)}::jsonb,${expires}
        FROM pilot_web_push_devices WHERE id=${device.id} AND revision=${device.revision} ON CONFLICT DO NOTHING`)
          )
            continue;
          if (jobs) await jobs.enqueueIn(tx, backup(id, new Date(Date.now() + 20000)));
          pending.push(id);
        }
        return pending;
      }),
    );
    if (!ids.length) return "undeliverable";
    const start = async () => {
      if (message.skipPhonePush) {
        if (await message.skipPhonePush()) {
          await runAsSystem(
            "finish read web alerts",
            () =>
              this.prisma
                .$executeRaw`UPDATE pilot_web_push_deliveries SET finished=true WHERE id=ANY(${ids})`,
          );
          return false;
        }
      } else if (!notice.call) await delay(1500);
      return (await Promise.all(ids.map((id) => this.attempt(id, jobs, previews)))).some(Boolean);
    };
    if (jobs) {
      void start().catch(() => warnPush("browser", "delivery"));
      return "delivered";
    }
    return (await start()) ? "delivered" : "undeliverable";
  }
}

export function webPushChannel(prisma: PrismaClient, encryption: EncryptedSecretStore) {
  const keys = vapid(process.env);
  return keys ? new WebPushChannel(prisma, encryption, keys) : undefined;
}
