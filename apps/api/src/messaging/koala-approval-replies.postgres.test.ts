import { randomUUID } from "node:crypto";
import type { InboundEmail } from "@rakazo/adapters";
import { koalaAnswerPendingApproval, MessagingDelivery } from "@rakazo/adapters";
import { koalaApprovalFixture } from "@rakazo/adapters/koala-approvals-test-support";
import type { MessageBlock } from "@rakazo/contracts";
import { chatAppAskText } from "@rakazo/core";
import {
  createDb,
  createThreadEvents,
  listKoalaApprovals,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { claimBotEmailAddress } from "../email/bot-email-address.js";
import { receiveBotEmail } from "../email/email-inbound.js";
import type { KoalaApprovalAnswerer } from "./koala-approval-replies.js";
import { createMessagingInboundHandler } from "./messaging-inbound.js";

/**
 * Koala fork, memoria fase 5, on PostgreSQL with the restricted login and fake channels: the card
 * a chat app or an email gets carries the pending id; «sì kp_…» written back from WhatsApp, or
 * from the owner's own signed email, answers that approval as them and the run resumes.
 */
const DOMAIN = "agenti.test";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala approvals from real channels (fake transport)",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    let fixture: ReturnType<typeof koalaApprovalFixture>;
    const phone = `+39000${Math.floor(Math.random() * 1e7)}`;
    let ownerEmail: string;
    const jobs = {
      enqueue: vi.fn(async () => undefined),
      enqueueIn: vi.fn(async () => undefined),
      enqueueManyIn: vi.fn(async () => undefined),
      lockQueueIn: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      cancelIn: vi.fn(async () => undefined),
      pendingUntil: vi.fn(async () => ({ until: null, own: false })),
      releaseFollowersIn: vi.fn(async () => undefined),
    };
    const owner = () => ({ spaceId: company.spaceId, userId: company.people.owner });
    const card = (runId: string) =>
      runAsSystem("test read", async () => {
        const message = await db.prisma.message.findFirstOrThrow({
          where: { runId, role: "bot" },
          select: { blocks: true },
        });
        return (message.blocks as MessageBlock[]).find((block) => block.kind === "ask")!;
      });

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      company = await seedKoalaPracticeCompany(db.prisma, "canali");
      fixture = koalaApprovalFixture(db.prisma, company);
      ownerEmail = await runAsSystem("test fixture: the owner's phone and email", async () => {
        const identity = await db.prisma.messagingIdentity.findFirstOrThrow({
          where: { userId: company.people.owner },
        });
        await db.prisma.messagingIdentity.update({
          where: { id: identity.id },
          data: {
            provider: "whatsapp",
            address: phone,
            verifiedAt: new Date(),
            dmThreadId: `wa-${randomUUID()}`,
          },
        });
        const user = await db.prisma.user.update({
          where: { id: company.people.owner },
          data: { emailVerified: true },
        });
        return user.email.toLowerCase();
      });
    });
    afterAll(async () => {
      await db?.pool.end();
    });

    it("writes the short code in the card and takes «sì 4KX9P2» from WhatsApp", async () => {
      const action = await fixture.waitingAction({
        to: "cliente@example.test",
        subject: "Inventato",
      });
      const ask = await card(action.runId);
      expect(ask).toMatchObject({ kind: "ask", koalaPendingId: action.pendingId });
      const code = (ask as { koalaPendingCode?: string }).koalaPendingCode!;
      expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
      expect(chatAppAskText(ask)).toContain(`«sì ${code}»`);
      expect(chatAppAskText(ask)).not.toContain(action.pendingId);
      const recorder = new MessagingDelivery({
        prisma: db.prisma,
        messaging: {} as never,
        events: createThreadEvents(db.prisma),
        jobs,
        artifacts: { get: vi.fn() },
      });
      const sent = vi.fn(async () => undefined);
      const events = createThreadEvents(db.prisma);
      const inbound = createMessagingInboundHandler({
        prisma: db.prisma,
        events,
        jobs,
        delivery: { recordIn: recorder.recordIn.bind(recorder), send: sent },
        sandbox: {} as never,
        provision: vi.fn(),
        openSignup: false,
        koalaApprovals: (input) =>
          koalaAnswerPendingApproval({ prisma: db.prisma, events, jobs }, input),
      });
      const identity = await runAsSystem("test read", () =>
        db.prisma.messagingIdentity.findFirstOrThrow({ where: { address: phone } }),
      );
      await runAsSystem("fake WhatsApp webhook", () =>
        inbound({
          type: "message",
          provider: "whatsapp",
          handle: `wa-${randomUUID()}`,
          threadId: identity.dmThreadId!,
          isDirect: true,
          from: phone,
          fromLabel: "Titolare",
          channelName: null,
          participants: [phone],
          content: `Sì ${code.toLowerCase()}`,
          mediaUrl: null,
        }),
      );
      expect(await fixture.state(action)).toMatchObject({
        run: "queued",
        effect: "approved",
        pending: "answered",
      });
      const [approval] = await runAsTenant(owner(), () =>
        listKoalaApprovals(db.prisma, owner(), { subjectId: action.effectId }),
      );
      expect(approval).toMatchObject({ channel: "whatsapp", approverUserId: company.people.owner });
      // The person is told what the answer did, on the same line.
      const reply = await runAsSystem("test read", () =>
        db.prisma.messagingOutbound.findMany({
          where: { identityId: identity.id },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { body: true },
        }),
      );
      expect(reply[0]?.body).toContain("approvato");
      expect(sent).toHaveBeenCalled();
      // Someone else's phone with the same code changes nothing.
      await runAsSystem("fake WhatsApp webhook", () =>
        inbound({
          type: "message",
          provider: "whatsapp",
          handle: `wa-${randomUUID()}`,
          threadId: `wa-${randomUUID()}`,
          isDirect: true,
          from: "+390009999999",
          fromLabel: null,
          channelName: null,
          participants: ["+390009999999"],
          content: `no ${code}`,
          mediaUrl: null,
        }),
      );
      expect(await fixture.state(action)).toMatchObject({ effect: "approved" });
    });

    it("takes «no 4KX9P2» from the owner's own signed email, and nothing from anyone else", async () => {
      const address = `koala${randomUUID().slice(0, 8)}`;
      await runAsSystem("test fixture: the agent's address", () =>
        claimBotEmailAddress(db.prisma, DOMAIN, company.botId, address),
      );
      const action = await fixture.waitingAction({ to: "fornitore@example.test" });
      const code = ((await card(action.runId)) as { koalaPendingCode?: string }).koalaPendingCode!;
      const email = (from: string, text: string): InboundEmail => ({
        key: `<${randomUUID()}@example.test>`,
        from: { address: from, name: "" },
        authenticated: true,
        senderAuthenticated: true,
        unauthenticatedReason: null,
        temporaryFailure: false,
        to: [`${address}@${DOMAIN}`],
        cc: [],
        subject: "Re: richiesta",
        date: null,
        text,
        modelText: text,
        wholeText: text,
        automated: false,
        autoGenerated: false,
        attachments: [],
        messageId: `<${randomUUID()}@example.test>`,
        references: [],
      });
      const events = createThreadEvents(db.prisma);
      const receive = (message: InboundEmail) =>
        runAsSystem("fake inbound email", () =>
          receiveBotEmail(
            {
              prisma: db.prisma,
              events: { sendUserMessage: vi.fn(), notify: vi.fn(async () => undefined) } as never,
              jobs,
              domain: DOMAIN,
              secret: "unused",
              readEmail: async () => message,
              koalaApprovals: ((input) =>
                koalaAnswerPendingApproval(
                  { prisma: db.prisma, events, jobs },
                  input,
                )) satisfies KoalaApprovalAnswerer,
            } as never,
            `${address}@${DOMAIN}`,
            new Uint8Array([1]),
          ),
        );
      expect(await receive(email("sconosciuto@example.test", `sì ${code}`))).not.toMatchObject({
        approval: "answered",
      });
      expect(await fixture.state(action)).toMatchObject({ effect: "intended", pending: "waiting" });
      expect(
        await receive(
          email(ownerEmail, `no ${code}\n\nIl ${new Date().toISOString()} hai scritto:`),
        ),
      ).toMatchObject({ approval: "answered" });
      expect(await fixture.state(action)).toMatchObject({ run: "queued", effect: "denied" });
      const [approval] = await runAsTenant(owner(), () =>
        listKoalaApprovals(db.prisma, owner(), { subjectId: action.effectId }),
      );
      expect(approval).toMatchObject({ decision: "denied", channel: "email" });
    });
  },
);
