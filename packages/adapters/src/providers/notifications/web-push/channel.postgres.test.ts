import { randomUUID } from "node:crypto";
import { asSystem, createDb } from "@rakazo/db";
import { expect, it } from "vitest";
import { ExpoPushProvider } from "../../../notifications/expo-push.js";
import { MemoryPushTokenStore } from "../../../notifications/push-token-store.test-support.js";
import type { ExecutorDeps } from "../../../runs/executor/executor-deps.js";
import { notifyRun } from "../../../runs/lifecycle/run-notifications.js";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { WebPushChannel } from "./channel.js";

it.skipIf(!process.env.VERIFY_DATABASE || !process.env.DATABASE_URL)(
  "binds web push to the current session, owner and membership and retires rejected endpoints",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const system = asSystem(db.prisma);
    const ids = [randomUUID(), randomUUID()];
    const [a, b] = ids as [string, string];
    let gone = false;
    const sent: string[] = [];
    const channel = new WebPushChannel(
      db.prisma,
      new EncryptedSecretStore("offline-push-encryption-key"),
      { publicKey: "fake", privateKey: "fake", subject: "mailto:admin@example.invalid" },
      async (_sub, _keys, payload, _urgent, current) => {
        if (!(await current())) return "skipped";
        if (gone) return "gone";
        sent.push(payload.title);
        return "sent";
      },
    );
    const endpoint = `https://web.push.apple.com/${a}`;
    const enable = { action: "enable" as const, endpoint, keys: { auth: "fake", p256dh: "fake" } };
    const context = (id: string) => ({ actor: { userId: id, spaceId: id }, sessionId: id });
    try {
      for (const id of ids) {
        await system.user.create({ data: { id, name: "Fixture", email: `${id}@example.invalid` } });
        await system.session.create({
          data: { id, userId: id, token: id, expiresAt: new Date(Date.now() + 3600000) },
        });
        await system.organization.create({
          data: { id, name: "Fixture", slug: id, createdAt: new Date() },
        });
        await system.space.create({ data: { id, organizationId: id, name: "Fixture" } });
        await system.member.create({
          data: { id, userId: id, organizationId: id, role: "owner", createdAt: new Date() },
        });
        await system.spaceMember.create({
          data: {
            id,
            userId: id,
            organizationId: id,
            spaceId: id,
            role: "owner",
            createdAt: new Date(),
          },
        });
      }
      expect((await channel.manage(context(a), enable)).active).toBe(true);
      expect((await channel.manage(context(b), enable)).active).toBe(true);
      expect(await channel.has(a, a)).toBe(false);
      await channel.manage(context(a), { action: "disable", endpoint });
      expect(await channel.has(b, b)).toBe(true);
      const bot = await system.bot.create({
        data: {
          userId: b,
          spaceId: b,
          name: "Luna",
          color: "ink",
          notifyOnFinish: false,
          thread: { create: { userId: b, spaceId: b } },
        },
        include: { thread: true },
      });
      const threadId = bot.thread!.id;
      const owner = { userId: b, spaceId: b, threadId, botId: bot.id };
      const task = await system.task.create({
        data: { ...owner, prompt: "Fixture", status: "running" },
      });
      const run = await system.run.create({
        data: { ...owner, taskId: task.id, status: "running", trigger: "user" },
      });
      const row = await system.message.create({
        data: {
          threadId,
          seq: 1,
          role: "bot",
          botId: bot.id,
          runId: run.id,
          blocks: [{ kind: "ask", text: "private", status: "pending" }],
        },
      });
      const notifications = new ExpoPushProvider(
        Object.assign(new MemoryPushTokenStore(), { web: channel }),
      );
      const deps = { prisma: system, events: {}, notifications } as unknown as ExecutorDeps;
      const message = {
        kind: "help" as const,
        threadId,
        botId: bot.id,
        webMessageId: row.id,
        title: "private",
        body: "private",
      };
      await notifyRun(deps, run, message);
      expect(sent).toEqual([]);
      await system.bot.update({ where: { id: bot.id }, data: { notifyOnFinish: true } });
      await notifyRun(deps, run, message);
      expect(sent).toEqual(["Luna asked you a question"]);
      const contextForPush = {
        ...owner,
        traceId: "test",
        operationId: "test",
        signal: new AbortController().signal,
      };
      const deliver = () =>
        channel.deliver({ ...message, skipPhonePush: async () => false }, contextForPush, true);
      expect(await deliver()).toBe("undeliverable");
      await system.threadRead.upsert({
        where: { threadId_userId: { threadId, userId: b } },
        create: { threadId, spaceId: b, userId: b, lastReadSeq: 1 },
        update: { lastReadSeq: 1 },
      });
      expect(
        await channel.deliver(
          { ...message, kind: "completion", runId: run.id },
          contextForPush,
          true,
        ),
      ).toBe("undeliverable");
      await system.threadRead.update({
        where: { threadId_userId: { threadId, userId: b } },
        data: { lastReadSeq: 0 },
      });
      await system.message.update({
        where: { id: row.id },
        data: { blocks: [{ kind: "ask", text: "private", status: "answered" }] },
      });
      expect(await deliver()).toBe("undeliverable");
      expect(sent).toHaveLength(1);
      await system.message.update({
        where: { id: row.id },
        data: {
          blocks: [{ kind: "ask", approvalEffectId: "effect", text: "private", status: "pending" }],
        },
      });
      expect(await deliver()).toBe("delivered");
      expect(sent.at(-1)).toBe("Luna needs your confirmation");
      expect(
        await channel.deliver(
          { ...message, kind: "completion", runId: run.id, skipPhonePush: async () => false },
          contextForPush,
          true,
        ),
      ).toBe("delivered");
      expect(sent.at(-1)).toBe("Luna finished a task");
      gone = true;
      expect((await channel.manage(context(b), { action: "test", endpoint })).active).toBe(false);
      expect(await channel.has(b, b)).toBe(false);
      await channel.manage(context(a), enable);
      await system.spaceMember.delete({ where: { id: a } });
      expect(await channel.has(a, a)).toBe(false);
      await channel.manage(context(b), enable);
      await system.session.delete({ where: { id: b } });
      expect(await channel.has(b, b)).toBe(false);
      await expect(channel.manage(context(b), enable)).rejects.toThrow("Sign in again");
    } finally {
      await system.organization.deleteMany({ where: { id: { in: ids } } });
      await system.user.deleteMany({ where: { id: { in: ids } } });
      await db.pool.end();
    }
  },
);
