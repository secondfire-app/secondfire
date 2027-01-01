import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorRoute,
  JobPublisher,
} from "@secondfire/adapter-kit";
import type {
  HomeMailRevision,
  HomeSendInput,
  HomeSendTarget,
  MessageBlock,
} from "@secondfire/contracts";
import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  createThreadMessage,
  dropHomeSend,
  pendingAskIn,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  storedMessageBlocks,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpAccount } from "../../integrations/secondfire-connected-source.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { completeCard } from "../../runs/tools/freefall/complete-card.js";
import { confirmedCall, rememberGate } from "../../runs/tools/freefall/confirmed/confirmed-call.js";
import type { ToolCall } from "../../runs/tools/run-tool-gate.js";
import type { ApprovalCardOptions } from "../approval-ask.js";
import { receipt } from "./receipt.js";
import { readProposal } from "./review.js";
import { reviseMail } from "./revise.js";
import { decideSend, releaseSend } from "./send.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "one-time Home sends (PostgreSQL)",
  () => {
    let db: ReturnType<typeof createDb>, system: PrismaClient;
    let person: Awaited<ReturnType<typeof provisionMessagingIdentity>>;
    beforeAll(() => {
      db = createDb(url!);
      system = asSystem(db.prisma);
    });
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      person = await runAsSystem("Fictional mail", () =>
        provisionMessagingIdentity(db.prisma, {
          provider: "test",
          address: `send-${randomUUID()}`,
        }),
      );
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await system.messagingIdentity.deleteMany({ where: { userId: person.userId } });
      await system.organization.deleteMany({ where: { id: person.spaceId } });
      await system.user.deleteMany({ where: { id: person.userId } });
    });
    afterAll(async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    });
    async function fixture(attached = true) {
      const { spaceId, userId, botId, threadId } = person;
      const devices = [randomUUID(), randomUUID()];
      await system.session.createMany({
        data: devices.map((id) => ({
          id,
          userId,
          expiresAt: new Date(Date.now() + 3600000),
          token: randomUUID(),
        })),
      });
      const connection = await system.mcpServer.create({
        data: {
          userId,
          spaceId,
          name: "Example Mail",
          slug: "mail",
          transport: "http",
          allBots: true,
          endpoint: "https://gmailmcp.googleapis.com/mcp/v1",
        },
      });
      const run = await system.run.create({
        data: {
          spaceId,
          userId,
          botId,
          threadId,
          prompt: "Prepare",
          status: "waiting_input",
          trigger: "user",
        },
      });
      const route = {
        connectorId: "mcp",
        resourceId: connection.id,
        resourceRevision: connection.revision,
        toolName: "send_message",
        gmailConfirmation: true,
      };
      const file =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const request = (data: string) => [
        CATALOG_APPROVAL_TOOL,
        "direct",
        {
          route,
          args: {
            to: ["a@example.test"],
            subject: "Review",
            body: "Please read",
            attachments: attached ? [{ filename: "note.png", data }] : [],
          },
        },
      ];
      const effect = await system.externalEffect.create({
        data: {
          spaceId,
          runId: run.id,
          kind: "mcp__mail__send_message",
          status: "intended",
          idempotencyKey: randomUUID(),
          request: request(file),
        },
      });
      const message = await createThreadMessage(system, {
        threadId,
        botId,
        role: "bot",
        runId: run.id,
        blocks: [
          {
            kind: "ask",
            approvalEffectId: effect.id,
            text: "Send?",
            status: "pending",
            detailFormat: "text",
            detail: attached
              ? "To: a@example.test\nSubject: Review\nAttachments: note.png (68 B)\n\nMessage\nPlease read"
              : "To: a@example.test\nSubject: Review\n\nMessage\nPlease read",
            actions: [
              { id: "allow", label: "Once" },
              { id: "deny", label: "No" },
            ],
          },
        ],
      });
      const target = {
        botId,
        threadId,
        runId: run.id,
        messageId: message.id,
        approvalEffectId: effect.id,
        blockIndex: 0,
      };
      const { prisma } = db,
        events = createThreadEvents(prisma);
      const jobs = {
        enqueue: vi.fn<JobPublisher["enqueue"]>(async () => {}),
        enqueueIn: vi.fn<JobPublisher["enqueueIn"]>(async () => {}),
        cancel: vi.fn(async () => {}),
        cancelIn: vi.fn(async () => {}),
        enqueueManyIn: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
      } satisfies JobPublisher;
      const deps = { prisma, jobs, events };
      const view = (card: HomeSendTarget = target) =>
        runAsTenant(person, () => readProposal(prisma, person, { ...card, preview: 0 }, "offer"));
      const version = (await view())?.review?.version;
      if (!version) throw new Error("Missing offer");
      const decide = (
        action: HomeSendInput["action"],
        device = devices[0]!,
        change: Partial<HomeSendInput> = {},
      ) =>
        runAsTenant(person, () =>
          decideSend(deps, person, device, { ...target, version, action, ...change }),
        );
      const edit = (changes: Partial<HomeMailRevision> = {}, device = devices[0]!) =>
        runAsTenant(person, () =>
          reviseMail(deps, person, device, {
            ...target,
            version,
            subject: "Revised",
            body: "Please review again",
            ...changes,
          }),
        );
      const release = () =>
        runAsTenant(person, () => releaseSend(deps, { runId: run.id, version }));
      const ordinary = (answer = "allow") =>
        runAsTenant(person, () =>
          events.answerRunInput({ ...target, spaceId, answeredByUserId: userId, answer }),
        );
      const status = async () => [
        (await system.run.findUniqueOrThrow({ where: { id: run.id } })).status,
        (await system.externalEffect.findUniqueOrThrow({ where: { id: effect.id } })).status,
      ];
      const advance = (late = false) =>
        system.$executeRaw`UPDATE pilot_home_sends SET accepted_at=accepted_at - ${late ? 45 : 6}*interval '1 second',release_at=release_at-${late ? 45 : 6}*interval '1 second' WHERE id=${version}`;
      return {
        devices,
        deps,
        target,
        version,
        view,
        edit,
        decide,
        release,
        ordinary,
        status,
        advance,
        jobs,
        connectionId: connection.id,
        swapFile: () =>
          system.externalEffect.update({
            where: { id: effect.id },
            data: { request: request(file.replace("Nk+", "Nk/")) },
          }),
      };
    }
    it("saves just one of two edits and retires the previous question on every device", async () => {
      const f = await fixture();
      const original = await f.view();
      const results = await Promise.all(
        f.devices.map((device, index) => f.edit({ subject: `Edit ${index}` }, device)),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      const next = results.find((result) => result !== null)!;
      expect(next.messageId).not.toBe(f.target.messageId);
      expect(await f.view()).toBeNull();
      expect(await f.edit()).toBeNull();
      expect(await f.decide("reserve")).toBeNull();
      expect(await f.ordinary()).toBe(false);
      expect(
        await runAsTenant(person, () =>
          f.deps.events.answerRunInput({
            ...f.target,
            approvalEffectId: undefined,
            spaceId: person.spaceId,
            answeredByUserId: person.userId,
            answer: "allow",
          }),
        ),
      ).toBe(false);

      const current = await f.view(next);
      expect(current?.review?.original).toEqual({
        to: original!.to,
        subject: "Review",
        body: "Please read",
      });
      expect(current?.review?.version).not.toBe(f.version);
      expect(current?.subject).toBe(`Edit ${results.indexOf(next)}`);
      expect(current?.attachments).toEqual(original?.attachments);
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
      expect(f.jobs.enqueue).not.toHaveBeenCalled();

      const again = await f.edit({
        ...next,
        version: current!.review!.version,
        body: "Final text",
      });
      const final = await f.view(again!);
      expect(final?.review?.original).toEqual(current?.review?.original);
      expect(final?.body).toBe("Final text");
      expect(await f.view(next)).toBeNull();
      const version = final!.review!.version;
      const decision = await f.decide("reserve", f.devices[1], { ...again, version });
      expect(decision?.state).toBe("held");
      await system.$executeRaw`UPDATE pilot_home_sends SET accepted_at=accepted_at-interval '6 seconds', release_at=release_at-interval '6 seconds' WHERE id=${version}`;
      await runAsTenant(person, () => releaseSend(f.deps, { runId: f.target.runId, version }));
      expect(await f.status()).toEqual(["queued", "approved"]);
      expect(f.jobs.enqueue).toHaveBeenCalledOnce();
    });
    it("allows a new address without a file and still requires a fresh decision", async () => {
      const f = await fixture(false);
      const next = await f.edit({ address: "other@example.test" });
      const mail = await f.view(next!);
      expect(mail?.to).toBe("other@example.test");
      expect(mail?.review?.original?.to).toBe("a@example.test");
      expect(await f.ordinary()).toBe(false);
      expect(await f.decide("reserve", undefined, { ...next })).toBeNull();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
    });
    it("draws marks on a revised card while the send keeps the exact typed codes", async () => {
      const f = await fixture();
      const subject = "Code \\u{202e}";
      const body = "See \\u{2067} in this note";
      const next = await f.edit({ subject, body });
      const stored = await system.message.findUniqueOrThrow({
        where: { id: next!.messageId },
        select: { id: true, blocks: true },
      });
      const detail = pendingAskIn(stored)!.ask.detail;
      expect(detail).toContain("Code \\u{5c}u{202e}");
      expect(detail).toContain("See \\u{5c}u{2067} in this note");
      const mail = await f.view(next!);
      expect(mail).toMatchObject({ subject, body });
      expect(
        await f.edit({ ...next, version: mail!.review!.version, body: "unread\u202e" }),
      ).toBeNull();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
    });
    /** The card the 170's own code makes for this email, and the call that sends it once answered. */
    async function confirmed(f: Awaited<ReturnType<typeof fixture>>, lead = "") {
      const effect = () =>
        system.externalEffect.findUniqueOrThrow({ where: { id: f.target.approvalEffectId } });
      const sent: unknown[] = [];
      const connector = {
        execute: async function* (
          call: ConnectorCall,
          { confirmCall }: AdapterContext,
        ): AsyncGenerator<ConnectorEvent> {
          const server = await system.mcpServer.findUniqueOrThrow({
            where: { id: f.connectionId },
          });
          await confirmCall?.(mcpAccount(server.id, server.revision));
          sent.push(call.args);
          yield { type: "result", data: { content: [] } };
        },
      };
      const { spaceId, userId } = person;
      const context = { spaceId, userId, connectedConnections: [] } as unknown as AdapterContext;
      const ctx = {
        deps: { prisma: f.deps.prisma, connector },
        run: { spaceId, userId },
        runId: f.target.runId,
        secrets: [],
        context,
      } as unknown as RunContext;
      const prepare = async () => {
        const [, , { route: saved, args }] = (await effect()).request as never as [
          string,
          string,
          { route: ConnectorRoute; args: Record<string, unknown> },
        ];
        const route = { ...saved, catalogGroup: "Example Mail" };
        const name = "mcp__mail__send_message";
        const connectorCall = { tool: name, args, executionId: "send", route };
        const applied = { effect: { id: f.target.approvalEffectId } };
        const call = { name, args, connectorCall, applied } as unknown as ToolCall;
        return { call, connectorCall };
      };
      const { blocks } = await system.message.findUniqueOrThrow({
        where: { id: f.target.messageId },
      });
      const [ask] = blocks as never as [Extract<MessageBlock, { kind: "ask" }>];
      const card: ApprovalCardOptions = { mandatoryActions: ["send_email"], ownCard: () => ask };
      await runAsTenant(person, async () => {
        const { call } = await prepare();
        const made = await completeCard(ctx, f.target.approvalEffectId, call, card);
        if ("problem" in made) throw new Error(made.problem);
        const { block, fingerprints } = made;
        const shown = {
          ...block,
          detail: `${lead}${block.detail}`,
          secondfireGate: { mandatory: true, fingerprints },
        };
        await system.message.update({
          where: { id: f.target.messageId },
          data: { blocks: [shown] as never },
        });
      });
      return {
        sent,
        send: () =>
          runAsTenant(person, async () => {
            const { call, connectorCall } = await prepare();
            rememberGate(call, card, undefined);
            let last: ConnectorEvent | undefined;
            for await (const event of confirmedCall(ctx, call, connectorCall, context))
              last = event;
            return last;
          }),
        /** Something writes another text on the effect, without a card that shows it. */
        async change() {
          const { request } = await effect();
          const next = structuredClone(request) as never as [string, string, { args: object }];
          Object.assign(next[2].args, { body: "Never shown" });
          await system.externalEffect.update({
            where: { id: f.target.approvalEffectId },
            data: { request: next as never },
          });
        },
      };
    }

    it("sends a corrected email, with what its card said first still above it", async () => {
      const f = await fixture();
      const mail = await confirmed(f, "This work waits for your yes.\n\n");
      const next = await f.edit({ version: (await f.view())!.review!.version });
      const stored = await system.message.findUniqueOrThrow({
        where: { id: next!.messageId },
        select: { id: true, blocks: true },
      });
      expect(pendingAskIn(stored)!.ask.detail).toMatch(
        /^This work waits for your yes\.\n\nTo: a@example\.test\nSubject: Revised\n/,
      );
      const version = (await f.view(next!))!.review!.version;
      expect((await f.decide("reserve", undefined, { ...next, version }))?.state).toBe("held");
      await system.$executeRaw`UPDATE pilot_home_sends SET accepted_at=accepted_at - 6*interval '1 second',release_at=release_at-6*interval '1 second' WHERE id=${version}`;
      await runAsTenant(person, () => releaseSend(f.deps, { runId: f.target.runId, version }));
      expect((await f.status())[1]).toBe("approved");
      expect(await mail.send()).toMatchObject({ type: "result", data: { content: [] } });
      expect(mail.sent).toEqual([
        expect.objectContaining({ subject: "Revised", body: "Please review again" }),
      ]);
    });

    it("does not send a corrected email that changed after the yes", async () => {
      const f = await fixture();
      const mail = await confirmed(f);
      const next = await f.edit({ version: (await f.view())!.review!.version });
      const events = f.deps.events;
      const answer = { ...next!, spaceId: person.spaceId, answeredByUserId: person.userId };
      expect(
        await runAsTenant(person, () => events.answerRunInput({ ...answer, answer: "allow" })),
      ).toBeTruthy();
      await mail.change();
      await expect(mail.send()).rejects.toThrow("did not run");
      expect(mail.sent).toEqual([]);
    });

    it("will not correct another session, reroute a file or edit a live reservation", async () => {
      const f = await fixture();
      expect(await f.edit({}, randomUUID())).toBeNull();
      expect(await f.edit({ address: "other@example.test" })).toBeNull();
      expect(await f.edit({ subject: "Review", body: "Please read" })).toBeNull();
      expect(await f.edit({ body: " " })).toBeNull();
      expect((await f.view())?.review?.version).toBe(f.version);
      expect((await f.decide("reserve"))?.state).toBe("held");
      expect(await f.edit()).toBeNull();
      expect((await f.decide("cancel"))?.state).toBe("cancelled");
      expect(await f.edit()).toBeNull();
      const version = (await f.view())!.review!.version;
      await f.swapFile();
      expect(await f.edit({ version })).toBeNull();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
    });
    it("holds the exact proposal once, blocks an old client and releases only one answer across two attempts", async () => {
      const f = await fixture();
      const [first, again] = await Promise.all(f.devices.map((id) => f.decide("reserve", id)));
      expect(first?.state).toBe("held");
      expect(again).toMatchObject({ state: "held", releaseAt: first!.releaseAt });
      // Compact cards may cancel another window's hold without asking for the file.
      const compact = await runAsTenant(person, () =>
        readProposal(f.deps.prisma, person, f.target, "offer"),
      );
      expect(compact?.attachments[0]?.preview).toBeUndefined();
      expect(compact?.review?.held?.version).toBe(f.version);
      expect(compact?.review?.editable).toBeUndefined();
      expect(f.jobs.enqueueIn).toHaveBeenCalledOnce();
      expect(f.jobs.enqueueIn.mock.calls[0]?.[1]).toMatchObject({
        name: "approval.release",
        payload: { version: f.version, runId: f.target.runId },
      });
      expect(await f.ordinary()).toBe(false);
      // A rolling deployment might still run the old answer writer without the new hooks.
      await expect(
        system.externalEffect.update({
          where: { id: f.target.approvalEffectId },
          data: { status: "approved" },
        }),
      ).rejects.toThrow(/home_send_before_approval/);
      await f.release();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
      await f.advance();
      await Promise.all([
        f.release(),
        f.release(),
        f.release(),
        f.decide("cancel"),
        f.decide("cancel", f.devices[1]),
      ]);
      expect(await f.status()).toEqual(["queued", "approved"]);
      expect(f.jobs.enqueue).toHaveBeenCalledOnce();
      expect((await f.decide("reserve"))?.state).toBe("authorized");
    });
    it.each(["during", "due"] as const)(
      "an ordinary No closes the hold and denies the original card (%s)",
      async (when) => {
        const f = await fixture();
        await f.decide("reserve");
        if (when === "due") await f.advance();
        // Another device can still have the ordinary card, without a receipt or a countdown.
        expect(await f.ordinary("deny")).toBe(true);
        expect((await f.decide("status", f.devices[1]))?.state).toBe("cancelled");
        await f.advance();
        await f.release();
        expect(await f.status()).toEqual(["queued", "denied"]);
        expect(f.jobs.enqueue).not.toHaveBeenCalled();
      },
    );
    it("a No and an old Yes on two devices settle once as a refusal", async () => {
      const f = await fixture();
      await f.decide("reserve");
      expect(await Promise.all([f.ordinary(), f.ordinary("deny")])).toEqual([false, true]);
      expect((await f.decide("status"))?.state).toBe("cancelled");
      expect(await f.status()).toEqual(["queued", "denied"]);
    });
    it("does not claim to cancel an authorization that has already committed", async () => {
      const f = await fixture();
      await f.decide("reserve");
      await f.advance();
      await f.release();
      expect(await f.ordinary("deny")).toBe(false);
      expect((await f.decide("status"))?.state).toBe("authorized");
      expect(await f.status()).toEqual(["queued", "approved"]);
    });
    it.each(["status", "cancel", "reserve", "answer"] as const)(
      "retires an overdue hold on %s without a timer or recovery job, then requires a fresh Yes",
      async (action) => {
        const f = await fixture();
        await f.decide("reserve");
        await f.advance(true);
        if (action === "answer") {
          expect(await f.ordinary()).toBe(false);
          expect((await f.view())?.review?.version).not.toBe(f.version);
        } else {
          expect((await f.decide(action, f.devices[1]))?.state).toBe("invalid");
        }
        expect((await f.decide("reserve"))?.state).toBe("invalid");
        const next = (await f.view())?.review;
        expect(next?.version).toBeDefined();
        expect(next?.version).not.toBe(f.version);
        expect(next?.held).toBeUndefined();
        await f.release();
        expect(await f.status()).toEqual(["waiting_input", "intended"]);
        expect(f.jobs.enqueue).not.toHaveBeenCalled();
        expect(await f.ordinary()).toBe(true);
        expect(await f.status()).toEqual(["queued", "approved"]);
      },
    );
    it("stopping the original run during a hold prevents approval", async () => {
      const f = await fixture();
      await f.decide("reserve");
      await system.run.update({ where: { id: f.target.runId }, data: { status: "cancelled" } });
      await f.advance();
      await f.release();
      expect(await f.status()).toEqual(["cancelled", "intended"]);
      expect((await f.decide("status"))?.state).toBe("invalid");
    });
    it("cancels from a second device, rotates the version and ignores a late backup", async () => {
      const f = await fixture();
      await f.decide("reserve");
      expect((await f.decide("cancel", f.devices[1]))?.state).toBe("cancelled");
      expect(f.jobs.cancelIn).toHaveBeenCalledOnce();
      await f.advance();
      await f.release();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
      expect((await f.decide("reserve"))?.state).toBe("cancelled");
      expect((await f.view())?.review?.version).not.toBe(f.version);
    });
    it("remembers a cancellation delivered before a slow reserve", async () => {
      const f = await fixture();
      expect((await f.decide("cancel"))?.state).toBe("cancelled");
      expect((await f.decide("reserve"))?.state).toBe("cancelled");
      expect(f.jobs.enqueueIn).not.toHaveBeenCalled();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
    });
    it("rejects a stale card, an unrelated device and a different file under the same name", async () => {
      const f = await fixture();
      expect(await f.decide("reserve", randomUUID())).toBeNull();
      expect(await f.decide("reserve", undefined, { messageId: randomUUID() })).toBeNull();
      await f.swapFile();
      expect(await f.decide("reserve")).toBeNull();
      expect(f.jobs.enqueueIn).not.toHaveBeenCalled();
    });
    it.each(["session", "revision", "access", "bytes", "deadline", "late", "disabled"] as const)(
      "fails closed after a change to %s",
      async (cause) => {
        const f = await fixture();
        await f.decide("reserve");
        if (cause === "session") await system.session.delete({ where: { id: f.devices[0] } });
        if (cause === "access")
          await system.mcpServer.update({
            where: { id: f.connectionId },
            data: { allBots: false },
          });
        if (cause === "revision")
          await system.mcpServer.update({ where: { id: f.connectionId }, data: { revision: 2 } });
        if (cause === "bytes") await f.swapFile();
        if (cause === "deadline")
          await system.externalEffect.update({
            where: { id: f.target.approvalEffectId },
            data: { approvalDeadline: new Date(0) },
          });
        if (cause === "disabled") vi.stubEnv("SECONDFIRE_PILOT", "0");
        await f.advance(cause === "late");
        await f.release();
        expect(await f.status()).toEqual(["waiting_input", "intended"]);
        expect((await f.decide("status", f.devices[1]))?.state).toBe("invalid");
        expect(f.jobs.enqueue).not.toHaveBeenCalled();
      },
    );
    it("refuses a deadline inside the cancellation window and old automatic cards lacking one", async () => {
      const f = await fixture();
      await system.run.update({ where: { id: f.target.runId }, data: { trigger: "routine" } });
      expect((await f.view())?.review).toBeUndefined();
      await system.externalEffect.update({
        where: { id: f.target.approvalEffectId },
        data: { approvalDeadline: new Date(Date.now() + 3000) },
      });
      expect((await f.view())?.review).toBeUndefined();
      expect(await f.decide("reserve")).toBeNull();
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
    });
    it("offers the hold on a routine's card that starts with its deadline", async () => {
      const f = await fixture();
      await system.run.update({ where: { id: f.target.runId }, data: { trigger: "routine" } });
      await system.externalEffect.update({
        where: { id: f.target.approvalEffectId },
        data: { approvalDeadline: new Date(Date.now() + 600_000) },
      });
      const where = { id: f.target.messageId };
      const [card] = storedMessageBlocks(await system.message.findUniqueOrThrow({ where }));
      if (card?.kind !== "ask") throw new Error("Missing card");
      const show = (detail: string) =>
        system.message.update({ where, data: { blocks: [{ ...card, detail }] } });
      await show(`This work is waiting for your yes.\n\n${card.detail}`);
      expect((await f.view())?.review?.version).toBeDefined();
      await show(`${card.detail}\n\nSomething else`);
      expect(await f.view()).toBeNull();
    });
    it("requires the attachment preview and refuses another signed-in member both the offer and receipt", async () => {
      const f = await fixture();
      expect(
        (await runAsTenant(person, () => readProposal(db.prisma, person, f.target, "offer")))
          ?.review,
      ).toBeUndefined();
      await f.decide("reserve");
      const userId = randomUUID(),
        id = randomUUID(),
        member = { spaceId: person.spaceId, userId };
      await system.user.create({
        data: { id: userId, email: `${userId}@example.test`, name: "Second reader" },
      });
      try {
        await system.member.create({
          data: {
            id: randomUUID(),
            organizationId: person.spaceId,
            userId,
            role: "owner",
            createdAt: new Date(),
          },
        });
        await system.session.create({
          data: { userId, id, expiresAt: new Date(Date.now() + 3600000), token: randomUUID() },
        });
        await runAsTenant(member, async () => {
          expect(
            await readProposal(db.prisma, member, { ...f.target, preview: 0 }, "offer"),
          ).toBeNull();
          for (const action of ["cancel", "status", "reserve"] as const)
            expect(
              await decideSend(f.deps, member, id, { ...f.target, version: f.version, action }),
            ).toBeNull();
        });
        expect((await f.decide("status"))?.state).toBe("held");
        expect((await f.decide("cancel"))?.state).toBe("cancelled");
      } finally {
        await system.user.delete({ where: { id: userId } });
      }
    });
    it.each([200, 4999, 5000])(
      "uses database time at %i ms even if the request takes longer to check",
      async (elapsed) => {
        const f = await fixture();
        await f.decide("reserve");
        const cancelled = await runAsTenant(person, () =>
          db.prisma.$transaction(async (tx) => {
            const row = await receipt(tx, f.version);
            if (!row) throw new Error("Missing hold");
            await tx.$executeRaw`UPDATE pilot_home_sends SET
            accepted_at=transaction_timestamp()-${elapsed}*interval '1 millisecond',
            release_at=transaction_timestamp()+(5000-${elapsed})*interval '1 millisecond'
            WHERE id=${f.version}`;
            return dropHomeSend(tx, row, "cancelled");
          }),
        );
        expect(cancelled).toBe(elapsed < 5000);
        await f.advance();
        await f.release();
        expect(await f.status()).toEqual(
          elapsed < 5000 ? ["waiting_input", "intended"] : ["queued", "approved"],
        );
      },
    );
    it("refuses a late cancellation without authorizing before the normal transaction", async () => {
      const f = await fixture();
      await f.decide("reserve");
      await f.advance();
      expect((await f.decide("cancel"))?.state).toBe("held");
      expect(await f.status()).toEqual(["waiting_input", "intended"]);
      await f.release();
      expect((await f.decide("cancel"))?.state).toBe("authorized");
    });
    it("never promises a reservation if its durable backup could not commit", async () => {
      const f = await fixture();
      f.jobs.enqueueIn.mockRejectedValueOnce(new Error("Fixture failure"));
      await expect(f.decide("reserve")).rejects.toThrow("Fixture failure");
      expect(await f.decide("status")).toBeNull();
      expect(await f.ordinary()).toBe(true);
    });
  },
);
