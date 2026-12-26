import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AdapterContext, NotificationMessage } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { readMessageBlocks, runAsSystem } from "@rakazo/db";
import { webPushCopy } from "@rakazo/i18n/web-push";
import type { PushSubscription } from "web-push";
import { advisoryLock } from "../../../locks/advisory-lock.js";
import { credentialDigest } from "../../../secrets/credential-digest.js";
import type { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { allowedEndpoint, postPush, vapid } from "./transport.js";

type Device = { id: string; revision: string; ciphertext: string; locale: string | null };
type Action =
  | { action: "status"; endpoint?: string }
  | { action: "test" | "disable"; endpoint: string }
  | ({ action: "enable" } & PushSubscription);
type Notice = { kind: "question" | "approval" | "completion"; messageId: string };

export function pendingNotice(row: { id: string; blocks: unknown }): Notice | undefined {
  for (const block of readMessageBlocks(row).blocks) {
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
      };
  }
}

export function webPayload(
  message: NotificationMessage,
  notice: Notice,
  locale: string | null,
  spaceId: string,
  sound: boolean,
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
    title: copy[notice.kind].replace("{bot}", () => name),
    path,
    badge: message.badge,
    silent: !sound,
    tag: credentialDigest(
      [spaceId, message.threadId, notice.messageId, notice.kind].join(":"),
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
      SELECT d.id,d.revision,d.ciphertext,u.locale FROM web_push_devices d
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
          await tx.$executeRaw`DELETE FROM web_push_devices WHERE id=${id} OR "sessionId"=${sessionId}`;
          await tx.$executeRaw`INSERT INTO web_push_devices (id,"userId","sessionId",ciphertext,revision) VALUES (${id},${userId},${sessionId},${sealed.ciphertext},${randomUUID()})`;
          await tx.$executeRaw`DELETE FROM web_push_devices WHERE id IN (SELECT id FROM web_push_devices WHERE "userId"=${userId} ORDER BY registered DESC OFFSET 10)`;
        }),
      );
    }
    if (input.action === "disable") {
      await runAsSystem(
        "disable web push",
        () =>
          this.prisma
            .$executeRaw`DELETE FROM web_push_devices WHERE id=${id} AND "sessionId"=${sessionId} AND "userId"=${userId}`,
      );
      return { publicKey, active: false };
    }
    const device = (await this.devices(userId, spaceId, sessionId)).find((d) => d.id === id);
    if (input.action !== "test" || !device) return { publicKey, active: !!device };
    const result = await this.send(
      device,
      { title: webPushCopy(device.locale).test, path: "/app", tag: "test", silent: false },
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
  ) {
    const { id, revision } = device;
    const subscription = JSON.parse(
      await this.encryption.load(device.ciphertext, `web-push:${id}`),
    ) as PushSubscription;
    const claimed = await runAsSystem(
      "deduplicate web notifications",
      () => this.prisma.$executeRaw`
      UPDATE web_push_devices SET topic=${payload.tag},sent=clock_timestamp()
      WHERE id=${id} AND revision=${revision} AND (topic IS DISTINCT FROM ${payload.tag} OR sent < CURRENT_TIMESTAMP - interval '20 seconds')`,
    );
    if (!claimed) return "skipped";
    const result = await this.post(
      subscription,
      this.keys,
      payload,
      urgent,
      async () =>
        (await fresh()) &&
        (await this.devices(userId, spaceId)).some((d) => d.id === id && d.revision === revision),
    );
    if (result === "gone")
      await runAsSystem(
        "expire a web push subscription",
        () =>
          this.prisma
            .$executeRaw`DELETE FROM web_push_devices WHERE id=${id} AND revision=${revision}`,
      );
    return result;
  }

  async deliver(
    message: NotificationMessage,
    { userId, spaceId }: AdapterContext,
    sound: boolean,
  ): Promise<"delivered" | "undeliverable"> {
    if (message.kind === "completion" && !message.runId) return "undeliverable";
    if (message.kind !== "completion" && (message.kind !== "help" || message.attention === false))
      return "undeliverable";
    const devices = await this.devices(userId, spaceId);
    if (!devices.length) return "undeliverable";
    const read = async (id?: string) =>
      runAsSystem("check the web notification is still needed", async () => {
        const row = await this.prisma.message.findFirst({
          where: { id, threadId: message.threadId, thread: { spaceId }, role: "bot" },
          orderBy: { seq: "desc" },
          select: {
            id: true,
            blocks: true,
            seq: true,
            thread: { select: { reads: { where: { userId }, select: { lastReadSeq: true } } } },
          },
        });
        if (!row || (row.thread.reads[0]?.lastReadSeq ?? -1) >= row.seq) return;
        return message.kind === "completion"
          ? { kind: "completion" as const, messageId: row.id }
          : pendingNotice(row);
      });
    const notice = await read(message.webMessageId ?? message.messageId);
    if (!notice) return "undeliverable";
    if (message.skipPhonePush) {
      if (await message.skipPhonePush()) return "undeliverable";
    } else await delay(1500);
    // Private confirmations omit the native sender and avatar. Never derive a name from the preview.
    const sender =
      message.sender ??
      (await runAsSystem("read the bot name for a web notification", async () => {
        const bot = await this.prisma.bot.findFirst({
          where: { id: message.botId, spaceId },
          select: { name: true },
        });
        return bot && { botId: message.botId, name: bot.name };
      }));
    if (!sender) return "undeliverable";
    const results = await Promise.allSettled(
      devices.map((device) =>
        this.send(
          device,
          webPayload({ ...message, sender }, notice, device.locale, spaceId, sound),
          notice.kind !== "completion",
          async () => !!(await read(notice.messageId)),
          userId,
          spaceId,
        ),
      ),
    );
    return results.some((r) => r.status === "fulfilled" && r.value === "sent")
      ? "delivered"
      : "undeliverable";
  }
}

export function webPushChannel(prisma: PrismaClient, encryption: EncryptedSecretStore) {
  const keys = vapid(process.env);
  return keys ? new WebPushChannel(prisma, encryption, keys) : undefined;
}
