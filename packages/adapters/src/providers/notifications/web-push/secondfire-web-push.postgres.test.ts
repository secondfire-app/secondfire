import { randomUUID } from "node:crypto";
import type { JobPublisher } from "@secondfire/adapter-kit";
import { deferred } from "@secondfire/core/test-async";
import { asSystem, createDb } from "@secondfire/db";
import { expect, it } from "vitest";
import { ExpoPushProvider } from "../../../notifications/expo-push.js";
import { MemoryPushTokenStore } from "../../../notifications/push-token-store.test-support.js";
import type { ExecutorDeps } from "../../../runs/executor/executor-deps.js";
import { notifyRun } from "../../../runs/lifecycle/run-notifications.js";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { WebPushChannel } from "./channel.js";
import type { postPush } from "./transport.js";

it.skipIf(!process.env.VERIFY_DATABASE || !process.env.DATABASE_URL)(
  "binds web push to the current session, owner and membership and retires rejected endpoints",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const system = asSystem(db.prisma);
    const ids = [randomUUID(), randomUUID()];
    const [a, b] = ids as [string, string];
    let gone = false;
    let retryAt = 0;
    let requests = 0;
    const sent: string[] = [];
    const checks: string[] = [];
    const tags: string[] = [];
    const payloads: Parameters<typeof postPush>[2][] = [];
    const channel = new WebPushChannel(
      db.prisma,
      new EncryptedSecretStore("offline-push-encryption-key"),
      { publicKey: "fake", privateKey: "fake", subject: "mailto:admin@example.invalid" },
      async (_sub, _keys, payload, _urgent, current) => {
        if (!(await current())) return "skipped";
        if (gone) return "gone";
        requests++;
        payloads.push(payload);
        if (retryAt) return { retryAt };
        if (payload.check) checks.push(payload.check);
        tags.push(payload.tag);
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
      await expect(channel.manage(context(b), enable)).rejects.toThrow("already registered");
      expect(await channel.has(a, a)).toBe(true);
      const replacement = randomUUID();
      await system.session.create({
        data: {
          id: replacement,
          userId: a,
          token: replacement,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      await system.$transaction((tx) => channel.endSession(tx, a, a, replacement));
      expect(
        (
          await channel.manage(
            { ...context(a), sessionId: replacement },
            { action: "status", endpoint },
          )
        ).active,
      ).toBe(true);
      await system.session.delete({ where: { id: replacement } });
      expect((await channel.manage(context(b), enable)).active).toBe(true);
      for (let i = 0; i < 2; i++)
        expect(await channel.manage(context(b), { action: "test", endpoint })).toMatchObject({
          sent: true,
        });
      expect(new Set(tags).size).toBe(2);
      sent.length = 0;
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
      const run = await system.run.create({
        data: { ...owner, prompt: "Fixture", status: "running", trigger: "user" },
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
      expect(await channel.open(checks[0]!, b, b)).toBe(true);
      expect(await channel.open(checks[0]!, a, a)).toBe(false);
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
      expect(await channel.open(checks[0]!, b, b)).toBe(false);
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
      const callId = randomUUID();
      const call = {
        kind: "phone_call",
        callId,
        status: "connected",
        question: "private",
        to: "fake",
        toLabel: "Fixture",
        goal: "Fixture",
        lines: 0,
      };
      const card = await system.message.create({
        data: {
          threadId,
          botId: bot.id,
          role: "bot",
          seq: 2,
          clientNonce: `phone-call:${callId}`,
          blocks: [call],
        },
      });
      const phone = { ...message, webMessageId: undefined };
      const phoneContext = {
        ...contextForPush,
        operationId: `phone-call-question:${callId}`,
        traceId: callId,
      };
      expect(await channel.deliver(phone, phoneContext, true)).toBe("delivered");
      expect(sent.at(-1)).toBe("Luna asked you a question");
      const check = checks.at(-1)!;
      expect(await channel.open(check, b, b)).toBe(true);
      await system.message.update({
        where: { id: card.id },
        data: { blocks: [{ ...call, question: "another" }] },
      });
      expect(await channel.open(check, b, b)).toBe(false);

      // The name stays out of the first send and of its retry, whatever the job was reserved with.
      await system.user.update({ where: { id: b }, data: { locale: "it" } });
      const tokens = Object.assign(new MemoryPushTokenStore(), { web: channel });
      for (const [index, [first, retry]] of [
        [true, true],
        [false, false],
        [true, false],
      ].entries()) {
        const asked = await system.message.create({
          data: {
            threadId,
            botId: bot.id,
            seq: index + 3,
            role: "bot",
            blocks: [{ kind: "ask", text: "private", status: "pending" }],
          },
        });
        const scheduled = deferred<string>();
        let queued = 0;
        const jobs: JobPublisher = {
          async enqueueIn(_tx, job) {
            if (job.name === "web.push" && ++queued === 2) scheduled.resolve(job.payload.id);
          },
          async enqueue() {},
          async enqueueManyIn() {},
          async cancelIn() {},
          async close() {},
          async cancel() {},
        };
        const provider = (previews?: boolean) => new ExpoPushProvider(tokens, { jobs, previews });
        payloads.length = 0;
        retryAt = Date.now() + 90000;
        await provider(first).deliver(
          { ...message, webMessageId: asked.id, skipPhonePush: async () => false },
          contextForPush,
        );
        const id = await scheduled.promise;
        retryAt = 0;
        await system.$executeRaw`UPDATE pilot_web_push_deliveries SET due=clock_timestamp() WHERE id=${id}`;
        await provider(retry).retryWebPush(id);
        const title = (previews?: boolean) =>
          previews ? "Luna ti ha fatto una domanda" : "Nuovo messaggio";
        expect(payloads).toEqual(
          [first, retry].map((previews) => ({
            title: title(previews),
            path: `/app/${bot.id}`,
            badge: undefined,
            silent: true,
            tag: expect.stringMatching(/^[a-f0-9]{32}$/),
            check: id,
            closed: "Richiesta chiusa",
          })),
        );
        expect(JSON.stringify(payloads[1]).includes("Luna")).toBe(retry);
      }

      await system.user.update({ where: { id: b }, data: { locale: null } });

      for (const [index, state] of ["pending", "answered", "read"].entries()) {
        const pending = await system.message.create({
          data: {
            threadId,
            botId: bot.id,
            seq: index + 6,
            role: "bot",
            blocks: [{ kind: "ask", text: "private", status: "pending" }],
          },
        });
        const queued: Date[] = [];
        const scheduled = deferred<string>();
        const release = deferred<boolean>();
        const jobs: JobPublisher = {
          async enqueueIn(_tx, job) {
            if (job.name === "web.push") {
              queued.push(job.availableAt!);
              if (queued.length === 2) scheduled.resolve(job.payload.id);
            }
          },
          async enqueue() {},
          async enqueueManyIn() {},
          async cancelIn() {},
          async close() {},
          async cancel() {},
        };
        const before = requests;
        retryAt = Date.now() + 90000;
        expect(
          await channel.deliver(
            { ...message, webMessageId: pending.id, skipPhonePush: () => release.promise },
            contextForPush,
            true,
            jobs,
          ),
        ).toBe("delivered");
        expect(requests).toBe(before);
        release.resolve(false);
        const id = await scheduled.promise;
        expect(queued[1]!.getTime()).toBe(retryAt);
        retryAt = 0;
        if (state === "read")
          await system.threadRead.update({
            where: { threadId_userId: { threadId, userId: b } },
            data: { lastReadSeq: pending.seq },
          });
        if (state === "answered")
          await system.message.update({
            where: { id: pending.id },
            data: { blocks: [{ kind: "ask", text: "private", status: "answered" }] },
          });
        await system.$executeRaw`UPDATE pilot_web_push_deliveries SET due=clock_timestamp() WHERE id=${id}`;
        expect(await channel.attempt(id, jobs)).toBe(state === "pending");
        await system.$executeRaw`UPDATE pilot_web_push_deliveries SET due=clock_timestamp() WHERE id=${id}`;
        expect(await channel.attempt(id, jobs)).toBe(false);
        expect(requests - before).toBe(state === "pending" ? 2 : 1);
      }
      gone = true;
      expect((await channel.manage(context(b), { action: "test", endpoint })).active).toBe(false);
      expect(await channel.has(b, b)).toBe(false);
      await channel.manage(context(a), enable);
      await system.spaceMember.delete({ where: { id: a } });
      expect(await channel.has(a, a)).toBe(false);
      await channel.manage(context(a), { action: "disable", endpoint });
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
