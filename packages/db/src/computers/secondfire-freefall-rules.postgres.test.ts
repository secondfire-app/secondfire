import { randomUUID } from "node:crypto";
import { ALLOW_ANY_SITE_ANSWER, ANY_SITE_RULE_VALUE } from "@secondfire/contracts";
import { freefallRuleSite, pollUntil, SECONDFIRE_FREEFALL_EXPIRY_MS } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  listApprovalRules,
  OrganizationApprovalError,
  removeApprovalRule,
  saveApprovalRule,
} from "../bots/approval-settings.js";
import { createDb } from "../database/client.js";
import { runAsSystem, runAsTenant } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import { Prisma } from "../generated/prisma/client.js";
import { answerRunInput } from "../threads/thread-ask.js";
import { browserWorkCases } from "./secondfire-browser-work.test-support.js"; // SECONDFIRE: browser-work
import {
  isPrivateComputer,
  lockPilot,
  markPilotRuns,
  pilotConfirmationValid,
  pilotOn,
  pilotWatchAllowed,
  rememberPilotConfirmation,
  unassignedComputer,
  underPilot,
} from "./secondfire-freefall-access.js";
import {
  answerKind,
  freefallAccountRuleApplies,
  hasFreefallAllowRule,
  listFreefallAllowRules,
  removeFreefallAllowRule,
  saveFreefallAllowRule,
} from "./secondfire-freefall-rules.js";
import {
  stopTemporaryGrant,
  temporaryGrantApplies,
  temporaryGrants,
  temporaryTarget,
} from "./secondfire-freefall-temporary.js";
import { readPilot, turnPilotOff, turnPilotOn } from "./secondfire-pilot-choice.js";

async function setPilot(
  db: Parameters<typeof readPilot>[0],
  actor: Parameters<typeof readPilot>[1],
  botId: string,
  on: boolean,
) {
  if (on) await turnPilotOn(db, actor, botId, async () => [], []);
  else await turnPilotOff(db, actor, botId, async () => undefined);
  return readPilot(db, actor, botId);
}

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("Secondfire Freefall allow rules (Postgres RLS)", () => {
  const suffix = randomUUID();
  const orgId = `ff-org-${suffix}`;
  const space1 = `ff-space1-${suffix}`;
  const space2 = `ff-space2-${suffix}`;
  const userA = `ff-userA-${suffix}`;
  const userB = `ff-userB-${suffix}`;
  const bot1 = `ff-bot1-${suffix}`;
  const bot2 = `ff-bot2-${suffix}`;
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    await runAsSystem("seed Freefall allow rules test data", async () => {
      await db.prisma.organization.create({
        data: {
          id: orgId,
          name: "Freefall Test Org",
          slug: orgId,
          allowPermanentApprovals: true,
          createdAt: new Date(),
        },
      });
      await db.prisma.space.createMany({
        data: [
          { id: space1, organizationId: orgId, name: "Space 1" },
          { id: space2, organizationId: orgId, name: "Space 2" },
        ],
      });
      for (const userId of [userA, userB]) {
        await db.prisma.user.create({
          data: { id: userId, name: userId, email: `${userId}@example.test`, emailVerified: true },
        });
        await db.prisma.member.create({
          data: {
            id: userId,
            organizationId: orgId,
            userId,
            role: "member",
            createdAt: new Date(),
          },
        });
        for (const spaceId of [space1, space2]) {
          await db.prisma.spaceMember.create({
            data: {
              id: `${spaceId}-${userId}`,
              organizationId: orgId,
              spaceId,
              userId,
              role: "member",
              createdAt: new Date(),
            },
          });
        }
      }
      await db.prisma.bot.createMany({
        data: [
          {
            id: bot1,
            spaceId: space1,
            userId: userA,
            name: "Ada",
            access: "selected",
            color: "#4F5BD5",
          },
          {
            id: bot2,
            spaceId: space1,
            userId: userA,
            name: "Bruno",
            access: "selected",
            color: "#4F5BD5",
          },
        ],
      });
      for (const botId of [bot1, bot2]) await turnOn(space1, botId);
    });
  });

  afterAll(async () => {
    if (!db) return;
    await runAsSystem("cleanup Freefall allow rules test data", async () => {
      await db.prisma.organization.deleteMany({ where: { id: orgId } });
      await db.prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  afterEach(() => vi.unstubAllEnvs());

  function turnOn(spaceId: string, botId: string) {
    return db.prisma.$executeRaw`
      INSERT INTO secondfire_pilot_bots (space_id, bot_id, user_id) VALUES (${spaceId}, ${botId}, ${userA})
    `;
  }

  async function waitingForPilot() {
    const [row] = await db.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted AND classid = hashtext('secondfire_pilot')::oid
    `;
    return row!.n > 0;
  }

  function selectBot(scope: { spaceId: string; botId: string }) {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", JSON.stringify([scope]));
  }

  async function proposal(
    verdict: "allow" | "confirm",
    variant: "current" | "legacy" | "mismatch" | "fetch" = "current",
    label = "Apri scheda D14",
  ) {
    const scope = { spaceId: space1, userId: userA, botId: randomUUID() };
    const site = "https://records.example.test";
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv(
      "SECONDFIRE_FREEFALL_TARGETS",
      JSON.stringify([{ ...scope, site, company: "Officina Luna" }]),
    );
    const computerId = randomUUID();
    const card = await runAsSystem("prepare one private computer proposal", async () => {
      await db.prisma.computer.create({
        data: {
          id: computerId,
          spaceId: space1,
          userId: userA,
          kind: "docker",
          scope: "dedicated",
          scopeKey: `bot:${scope.botId}`,
          homeKey: scope.botId,
        },
      });
      await db.prisma.bot.create({
        data: {
          id: scope.botId,
          spaceId: space1,
          userId: userA,
          name: "Dora",
          access: "selected",
          color: "#4F5BD5",
          computerId,
        },
      });
      await turnOn(space1, scope.botId);
      const thread = await db.prisma.thread.create({ data: { ...scope, nextMessageSeq: 2 } });
      const data = { ...scope, threadId: thread.id, status: "waiting_input" };
      const source = await db.prisma.message.create({
        data: { threadId: thread.id, seq: 0, role: "user", authorUserId: userA, blocks: [] },
      });
      const run = await db.prisma.run.create({
        data: { ...data, prompt: "Prova D14", trigger: "user", sourceMessageId: source.id },
      });
      await markPilotRuns(db.prisma, Prisma.sql`r.id = ${run.id}`);
      const expiresAt = Date.now() + 60_000;
      const effect = await db.prisma.externalEffect.create({
        data: {
          spaceId: space1,
          runId: run.id,
          kind: variant === "fetch" ? "web_fetch" : "browser_act",
          status: "intended",
          idempotencyKey: randomUUID(),
          request:
            variant === "fetch"
              ? { url: site }
              : {
                  actions: [{ kind: "click", ref: "e1" }],
                  freefallSite: site,
                  ...(variant !== "legacy" && {
                    freefallEngine: {
                      site,
                      company: "Officina Luna",
                      label,
                      record: "D14",
                      ref: "e1",
                      computerId,
                      verdict,
                      expiresAt,
                      fingerprint: "1".repeat(64),
                      binding: "2".repeat(64),
                    },
                  }),
                },
        },
      });
      const message = await db.prisma.message.create({
        data: {
          threadId: thread.id,
          role: "bot",
          runId: run.id,
          seq: 1,
          blocks: [
            {
              kind: "ask",
              computerProposal: true,
              approvalEffectId: effect.id,
              ...(variant === "fetch"
                ? { anySite: true }
                : variant !== "legacy" && { engineExpiresAt: expiresAt }),
              detail: [
                variant === "mismatch" ? "Officina Sole" : "Officina Luna",
                "D14",
                site,
                label,
              ].join("\n"),
              ...(verdict === "allow" && { site, temporaryTarget: site }),
              text: "Aprire la scheda?",
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                ...(verdict === "allow"
                  ? [{ id: "always", label: "Always allow on this site" }]
                  : []),
                { id: "deny", label: "Stop" },
              ],
            },
          ],
        },
      });
      return {
        spaceId: space1,
        threadId: thread.id,
        runId: run.id,
        messageId: message.id,
        approvalEffectId: effect.id,
      };
    });
    if (variant === "current")
      await runAsTenant(scope, () =>
        rememberPilotConfirmation(db.prisma, { ...scope, id: card.runId }, card.approvalEffectId),
      );
    const readKey = async () => {
      const effect = await db.prisma.externalEffect.findUniqueOrThrow({
        where: { id: card.approvalEffectId },
      });
      return temporaryTarget(effect.kind, effect.request, site)!;
    };
    const answer = (value: string, userId = userA) =>
      runAsTenant({ spaceId: space1, userId }, () =>
        answerRunInput(db.prisma, { ...card, answeredByUserId: userId, answer: value }),
      );
    return { answer, scope, card, site, computerId, readKey };
  }

  it("reserves the enrolled home and the current shared computer, even for an unrelated bot", async () => {
    const { scope, computerId } = await proposal("allow");
    const shared = randomUUID();
    await runAsSystem("set up another computer for the second bot", async () => {
      await db.prisma.computer.create({
        data: {
          id: shared,
          spaceId: space1,
          userId: userA,
          kind: "docker",
          scope: "team",
          scopeKey: shared,
          homeKey: shared,
        },
      });
      await db.prisma.bot.create({
        data: {
          name: "Rina",
          spaceId: space1,
          userId: userB,
          color: "#4F5BD5",
          computerId: shared,
        },
      });
    });
    const check = () =>
      runAsTenant({ spaceId: space1, userId: userB }, async () => [
        await isPrivateComputer(db.prisma, scope, computerId),
        await unassignedComputer(db.prisma, space1, computerId),
        await unassignedComputer(db.prisma, space1, shared),
        await unassignedComputer(db.prisma, space1, shared, scope.botId),
      ]);
    expect(await check()).toEqual([true, false, true, false]);
    await runAsSystem("move the enrolled bot to the team computer", () =>
      db.prisma.bot.update({ where: { id: scope.botId }, data: { computerId: shared } }),
    );
    expect(await check()).toEqual([false, false, false, false]);
  });

  it("rejects a stale Always or ten-minute answer for an unverified click", async () => {
    const { answer } = await proposal("allow", "legacy");
    expect(await answer("always")).toBe(false);
    expect(await answer("ten_minutes")).toBe(false);
    expect(await answer("allow")).toBe(true);
  });

  it("saves no reusable permission from an old card for a button that sends", async () => {
    const { answer, scope, card, site, readKey } = await proposal(
      "allow",
      "current",
      "Invia fattura",
    );
    expect(await answer("always")).toBe(false);
    expect(await answer("ten_minutes")).toBe(false);
    await runAsTenant(scope, async () => {
      const run = { ...scope, runId: card.runId };
      expect(await temporaryGrantApplies(db.prisma, run, await readKey())).toBe(false);
      const rule = { ...scope, site, company: "Officina Luna" };
      expect(await hasFreefallAllowRule(db.prisma, { ...rule, actionKind: "browser_act" })).toBe(
        false,
      );
    });
    expect(await answer("allow")).toBe(true);
  });

  it("does not grant a computer permission for another person's run", async () => {
    const { answer, scope, site } = await proposal("allow");
    expect(await answer("always", userB)).toBe(false);
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () => {
      const rule = { ...scope, site, company: "Officina Luna", actionKind: "browser_act" as const };
      expect(await hasFreefallAllowRule(db.prisma, rule)).toBe(true);
      await removeFreefallAllowRule(db.prisma, rule);
    });
  });

  async function ordinaryCard(
    kind: string,
    old: {
      block?: object;
      request?: Prisma.InputJsonValue;
      actions?: Prisma.InputJsonValue;
      trigger?: string;
      askedAt?: Date;
    } = {},
  ) {
    const { card, scope, answer } = await proposal("allow", "legacy");
    vi.stubEnv("SECONDFIRE_FREEFALL_TARGETS", "");
    await runAsSystem("prepare an ordinary tool approval", async () => {
      await db.prisma.externalEffect.update({
        where: { id: card.approvalEffectId },
        data: {
          kind,
          ...(old.actions !== undefined && { batchActions: old.actions }),
          request:
            old.request ??
            (kind === "shell"
              ? { command: "git push origin main" }
              : { url: "https://example.test/" }),
        },
      });
      if (old.trigger)
        await db.prisma.run.update({
          where: { id: card.runId },
          data: { trigger: old.trigger },
        });
      await db.prisma.message.update({
        where: { id: card.messageId },
        data: {
          ...(old.askedAt && { createdAt: old.askedAt }),
          blocks: [
            {
              kind: "ask",
              approvalEffectId: card.approvalEffectId,
              ...old.block,
              text: kind,
              status: "pending",
              actions: [
                { id: "allow", label: "Allow" },
                { id: "always", label: "Always allow" },
                { id: "deny", label: "Stop" },
              ],
            },
          ],
        },
      });
    });
    /** The answer the server gives when it closes a card itself. */
    const close = () =>
      runAsTenant(scope, () =>
        answerRunInput(db.prisma, {
          ...card,
          answeredByUserId: scope.userId,
          answer: "deny",
          expired: true,
        }),
      );
    return { scope, answer, card, close };
  }

  browserWorkCases(() => db.prisma, ordinaryCard); // SECONDFIRE: browser-work

  it("accepts a local blanket shell grant despite a narrower grant from another bot", async () => {
    const { scope } = await ordinaryCard("shell");
    await runAsTenant(scope, async () => {
      const grant = async (botId: string, matchKind: "tool" | "command", matchValue: string) => {
        const rule = { effect: "always_allow", matchKind, matchValue } as const;
        const { id } = await db.prisma.userActionApprovalRule.create({
          data: { ...rule, userId: scope.userId },
        });
        await db.prisma.$executeRaw`
          INSERT INTO secondfire_freefall_rule_origins (space_id, user_id, bot_id, rule_id)
          VALUES (${scope.spaceId}, ${scope.userId}, ${botId}, ${id})
        `;
        return { ...rule, id };
      };
      const general = await grant(scope.botId, "tool", "shell");
      const narrow = await grant(bot2, "command", "git push");
      const applies = (botId: string) =>
        freefallAccountRuleApplies(db.prisma, { ...scope, botId }, "shell", [narrow, general]);
      expect(await applies(scope.botId)).toBe(true);
      expect(await applies(bot2)).toBe(false);
      await removeApprovalRule(db.prisma, scope, general.id);
      expect(await applies(scope.botId)).toBe(false);
      await removeApprovalRule(db.prisma, scope, narrow.id);
    });
  });

  it("binds an ordinary account approval to its original bot and space until revoked", async () => {
    const { scope, answer } = await ordinaryCard("shell");
    expect(await answer("always")).toBe(true);
    const [saved] = await runAsTenant(scope, () => listApprovalRules(db.prisma, scope));
    const shell = { effect: "always_allow", matchKind: "command", matchValue: "git push" } as const;
    expect(saved).toMatchObject(shell);
    const rules = [{ ...shell, id: saved!.id }];
    const applies = (owner: Parameters<typeof freefallAccountRuleApplies>[1] = scope) =>
      freefallAccountRuleApplies(db.prisma, owner, "shell", rules);
    await runAsTenant(scope, async () => {
      expect(await applies()).toBe(true);
      const elsewhere = { ...shell, id: "other-rule", matchValue: "pnpm test" };
      expect(
        await freefallAccountRuleApplies(db.prisma, scope, "shell", [...rules, elsewhere]),
      ).toBe(false);
      expect(await applies({ ...scope, botId: bot2 })).toBe(false);
      expect(await applies({ ...scope, spaceId: space2 })).toBe(false);
      expect(await applies({ ...scope, userId: userB })).toBe(false);
      expect(await freefallAccountRuleApplies(db.prisma, scope, "write_file", rules)).toBe(false);
    });
    // The original scope in the query must not bypass the tenant on the connection.
    expect(await runAsTenant({ spaceId: space1, userId: userB }, () => applies())).toBe(false);
    expect(await runAsTenant({ spaceId: space2, userId: userA }, () => applies())).toBe(false);
    await runAsTenant(scope, async () => {
      await removeApprovalRule(db.prisma, scope, saved!.id);
      expect(await applies()).toBe(false);
      const reset = await db.prisma.$transaction((tx) => saveApprovalRule(tx, scope, shell));
      const replacement = { ...shell, id: reset.id };
      expect(await freefallAccountRuleApplies(db.prisma, scope, "shell", [replacement])).toBe(
        false,
      );
      await removeApprovalRule(db.prisma, scope, reset.id);
    });
  });

  it("refuses Always allow for deletion on an old card and in settings", async () => {
    const { scope, answer } = await ordinaryCard("delete_email");
    expect(await answer("always")).toBe(false);
    expect(await answer("allow")).toBe(true);
    await runAsTenant(scope, async () => {
      await expect(
        db.prisma.$transaction((tx) =>
          saveApprovalRule(tx, scope, {
            effect: "always_allow",
            matchKind: "tool",
            matchValue: "delete_email",
          }),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  it("takes a permanent yes to an app's send on an old card for that one call only", async () => {
    const { scope, answer } = await ordinaryCard("gmail-send-email");
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () => {
      expect(await listApprovalRules(db.prisma, scope)).toEqual([]);
      await expect(
        db.prisma.$transaction((tx) =>
          saveApprovalRule(tx, scope, {
            effect: "always_allow",
            matchKind: "tool",
            matchValue: "GMAIL_SEND_EMAIL",
          }),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  it.each([
    [
      "a mixed group",
      "COMPOSIO_MULTI_EXECUTE_TOOL",
      ["GMAIL_FETCH_EMAILS", "GMAIL_CREATE_LABEL", "GMAIL_SEND_EMAIL"],
    ],
    ["an action only its server's address explains", "mcp__shop__cancel_order", null],
    ["an operation of an app nobody classified", "mcp__desk__archive_ticket", null],
  ])("saves no rule from an old card for %s, and counts its yes once", async (_, kind, actions) => {
    const { scope, answer } = await ordinaryCard(kind, { ...(actions && { actions }) });
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () =>
      expect(await listApprovalRules(db.prisma, scope)).toEqual([]),
    );
  });

  it.each([
    ["a new card", { block: { secondfireGate: {} } }, undefined],
    ["the original product", {}, "0"],
  ])("still saves the harmless permission %s offers", async (_, old, pilot) => {
    const { scope, answer } = await ordinaryCard("mcp__desk__archive_ticket", old);
    if (pilot) vi.stubEnv("SECONDFIRE_PILOT", pilot);
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () => {
      const rules = await listApprovalRules(db.prisma, scope);
      expect(rules).toMatchObject([{ matchKind: "tool", matchValue: "mcp__desk__archive_ticket" }]);
      await removeApprovalRule(db.prisma, scope, rules[0]!.id);
    });
  });

  it("takes Send on an editable email for that one email, never for its recipients", async () => {
    const values = { kind: "email", to: "ada@example.test", subject: "Preventivo", body: "Ciao" };
    const { scope, answer } = await ordinaryCard("send_email", {
      request: { to: values.to, subject: values.subject, body: values.body },
      block: {
        outgoingDraft: {
          source: "Mail",
          values,
          keys: { to: "to", subject: "subject", body: "body" },
        },
        emailRecipients: [values.to],
      },
    });
    const sent = { ...values, body: "Ciao, ecco il preventivo" };
    expect(await answer(JSON.stringify({ outgoingDraft: sent, always: true }))).toBe(false);
    expect(await answer(JSON.stringify({ outgoingDraft: sent }))).toBe(true);
    await runAsTenant(scope, async () =>
      expect(await listApprovalRules(db.prisma, scope)).toEqual([]),
    );
  });

  const twoDays = 48 * 60 * 60 * 1000;
  it.each([
    ["a card", () => ({ block: { secondfireGate: { mandatory: true, expiresAt: Date.now() } } })],
    [
      "an old routine card",
      () => ({ trigger: "routine", askedAt: new Date(Date.now() - twoDays) }),
    ],
  ])("refuses a yes to %s after its deadline, and still takes a no", async (_, old) => {
    const { answer } = await ordinaryCard("gmail-send-email", old());
    expect(await answer("allow")).toBe(false);
    expect(await answer("deny")).toBe(true);
  });

  it("closes a card whose time is over", async () => {
    const { close } = await ordinaryCard("gmail-send-email", {
      block: { secondfireGate: { mandatory: true, expiresAt: Date.now() } },
    });
    expect(await close()).toBe(true);
  });

  it.each([
    ["accepts a yes", 0, true],
    ["refuses a yes", SECONDFIRE_FREEFALL_EXPIRY_MS, false],
  ])("%s to an old computer proposal posted %i ms ago", async (_, age, accepted) => {
    const { card, answer } = await proposal("allow", "legacy");
    await runAsSystem("age an old proposal", () =>
      db.prisma.message.update({
        where: { id: card.messageId },
        data: { createdAt: new Date(Date.now() - age) },
      }),
    );
    expect(await answer("allow")).toBe(accepted);
  });

  it.each([
    [
      "before the deadline",
      () => ({ block: { secondfireGate: { mandatory: true, expiresAt: Date.now() + twoDays } } }),
    ],
    ["to an old card in a chat", () => ({ askedAt: new Date(Date.now() - twoDays) })],
  ])("accepts an answer %s", async (_, old) => {
    const { answer } = await ordinaryCard("gmail-send-email", old());
    expect(await answer("allow")).toBe(true);
  });

  it("rejects a pending send after switching Pilot off and back on", async () => {
    const { scope, card, answer } = await ordinaryCard("send_email");
    selectBot(scope);
    await runAsTenant(scope, () =>
      rememberPilotConfirmation(db.prisma, { ...scope, id: card.runId }, card.approvalEffectId),
    );
    await setPilot(db.prisma, scope, scope.botId, false);
    await setPilot(db.prisma, scope, scope.botId, true);
    expect(await answer("allow")).toBe(false);
    expect(await answer("deny")).toBe(true);
  });

  it("still takes the answers of a normal run once Pilot is turned on while it works", async () => {
    const { scope, card, answer } = await ordinaryCard("send_email");
    await runAsSystem(
      "make it a normal run",
      () => db.prisma.$executeRaw`DELETE FROM secondfire_pilot_runs WHERE run_id = ${card.runId}`,
    );
    await setPilot(db.prisma, scope, scope.botId, false);
    await setPilot(db.prisma, scope, scope.botId, true);
    expect(await answer("allow")).toBe(true);
  });

  it("rejects a stale permanent payment answer and sensitive tool settings across the installation", async () => {
    const { scope, answer } = await ordinaryCard("paid_request");
    expect(await answer("always")).toBe(false);
    expect(await answer("allow")).toBe(true);
    await runAsTenant(scope, async () => {
      for (const matchValue of ["send_email", "secret_request", "forget_secret", "paid_request"]) {
        await expect(
          db.prisma.$transaction((tx) =>
            saveApprovalRule(tx, scope, { effect: "always_allow", matchKind: "tool", matchValue }),
          ),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      expect(await listApprovalRules(db.prisma, scope)).toEqual([]);
    });
  });

  it("preserves the original every-site choice for a legacy fetch card", async () => {
    const { answer, scope } = await proposal("allow", "fetch");
    expect(await answer(ALLOW_ANY_SITE_ANSWER, userB)).toBe(false);
    expect(await answer(ALLOW_ANY_SITE_ANSWER)).toBe(true);
    await runAsTenant(scope, async () => {
      const rules = await listApprovalRules(db.prisma, scope);
      expect(rules).toMatchObject([
        { effect: "always_allow", matchKind: "site", matchValue: ANY_SITE_RULE_VALUE },
      ]);
      await removeApprovalRule(db.prisma, scope, rules[0]!.id);
    });
  });

  it("rejects a card that describes another company but keeps Stop available", async () => {
    const { answer } = await proposal("allow", "mismatch");
    for (const choice of ["allow", "ten_minutes", "always"])
      expect(await answer(choice)).toBe(false);
    expect(await answer("deny")).toBe(true);
  });

  it.each(["shared", "switching", "second bot", "other company"])(
    "refuses a stale confirmation and keeps Stop available after a change to %s",
    async (change) => {
      const { answer, scope, site, computerId } = await proposal("allow");
      await runAsSystem("change a pending computer assignment", async () => {
        if (change === "shared")
          await db.prisma.computer.update({ where: { id: computerId }, data: { scope: "team" } });
        if (change === "switching")
          await db.prisma.bot.update({
            where: { id: scope.botId },
            data: { computerSwitching: true },
          });
        if (change === "second bot")
          await db.prisma.bot.create({
            data: { name: "Dino", spaceId: space1, userId: userA, color: "#4F5BD5", computerId },
          });
        if (change === "other company")
          vi.stubEnv(
            "SECONDFIRE_FREEFALL_TARGETS",
            JSON.stringify([{ ...scope, site, company: "Officina Sole" }]),
          );
      });
      for (const choice of ["allow", "ten_minutes", "always"])
        expect(await answer(choice)).toBe(false);
      expect(await answer("deny")).toBe(true);
    },
  );

  it("accepts only one owner answer for a mandatory engine card across devices", async () => {
    const { answer, card, scope, site } = await proposal("confirm");
    expect(await answer("allow", userB)).toBe(false);
    expect(await answer("ten_minutes")).toBe(false);
    const replies = await Promise.all([answer("allow"), answer("deny")]);
    expect(replies.filter(Boolean)).toHaveLength(1);
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      const effect = await db.prisma.externalEffect.findUniqueOrThrow({
        where: { id: card.approvalEffectId },
      });
      expect(effect.status).toBe(replies[0] ? "approved" : "denied");
      expect(await temporaryGrantApplies(db.prisma, { ...scope, runId: card.runId }, site)).toBe(
        false,
      );
    });
  });

  it.each(["completion", "reactivation"])(
    "never applies a ten-minute grant after %s",
    async (change) => {
      const { scope, answer, card, readKey } = await proposal("allow");
      expect(await answer("ten_minutes")).toBe(true);
      await runAsTenant(scope, async () => {
        const key = await readKey();
        const check = () => temporaryGrantApplies(db.prisma, { ...scope, runId: card.runId }, key);
        expect(await check()).toBe(true);
        if (change === "completion")
          await db.prisma.run.update({ where: { id: card.runId }, data: { status: "completed" } });
        else {
          await setPilot(db.prisma, scope, scope.botId, false);
          await setPilot(db.prisma, scope, scope.botId, true);
        }
        expect(await check()).toBe(false);
        expect(await temporaryGrants(db.prisma, scope)).toEqual([]);
      });
    },
  );

  it.each(["always", "ten_minutes"])(
    "saves the %s answer only for the displayed company",
    async (choice) => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
      try {
        const { answer, card, scope, site, readKey } = await proposal("allow");
        expect(await answer(choice)).toBe(true);
        expect(await answer("allow")).toBe(false);
        await runAsTenant(scope, async () => {
          const run = { ...scope, runId: card.runId };
          const key = await readKey();
          const rule = { ...scope, actionKind: "browser_act" as const, site };
          for (const company of ["Officina Luna", "Officina Sole", undefined]) {
            const own = company === "Officina Luna";
            expect(await hasFreefallAllowRule(db.prisma, { ...rule, company })).toBe(
              own && choice === "always",
            );
            expect(
              await temporaryGrantApplies(
                db.prisma,
                run,
                key.replace(
                  freefallRuleSite(site, "Officina Luna"),
                  freefallRuleSite(site, company),
                ),
              ),
            ).toBe(own && choice === "ten_minutes");
          }
          await removeFreefallAllowRule(db.prisma, rule);
          await stopTemporaryGrant(db.prisma, scope, card.approvalEffectId);
          expect(await hasFreefallAllowRule(db.prisma, { ...rule, company: "Officina Luna" })).toBe(
            false,
          );
          expect(await temporaryGrantApplies(db.prisma, run, key)).toBe(false);
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("rechecks the routine, bot, actor, space and original input when saving Always allow", async () => {
    const { scope, card, answer, site } = await proposal("allow");
    selectBot(scope);
    await runAsSystem("prepare scheduled proposal", async () => {
      const dbRun = await db.prisma.run.findUniqueOrThrow({
        select: { taskId: true, prompt: true },
        where: { id: card.runId },
      });
      const routine = await db.prisma.routine.create({
        data: { ...scope, name: "Test", prompt: dbRun.prompt, crons: [] },
      });
      await db.prisma.run.update({
        where: { taskId: dbRun.taskId },
        data: { routinePromptLength: dbRun.prompt.length },
      });
      const run = await db.prisma.run.update({
        where: { id: card.runId },
        data: { trigger: "routine", routineId: routine.id, sourceMessageId: null },
        include: { thread: true, sourceMessage: true },
      });
      const effect = { kind: "shell", request: {} };
      const check = () => answerKind(db.prisma, run, effect);
      expect(await check()).toBe("shell");
      await db.prisma.bot.update({ where: { id: scope.botId }, data: { access: "space" } });
      expect(await check()).toBeNull();
      await db.prisma.bot.update({
        where: { id: scope.botId },
        data: { conversationMode: "private" },
      });
      const privateChat = await db.prisma.thread.create({
        data: { spaceId: space1, userId: userA, memberBotId: scope.botId, memberUserId: userA },
      });
      const privateScope = { ...scope, threadId: privateChat.id, status: "running" };
      const privateRun = await db.prisma.run.create({
        data: {
          ...privateScope,
          trigger: "routine",
          routineId: routine.id,
          prompt: routine.prompt,
          routinePromptLength: routine.prompt.length,
        },
        include: { thread: true, sourceMessage: true },
      });
      await runAsSystem("begin it with Pilot", () =>
        markPilotRuns(db.prisma, Prisma.sql`r.id = ${privateRun.id}`),
      );
      expect(await answerKind(db.prisma, privateRun, effect)).toBe("shell");
      await db.prisma.bot.update({
        where: { id: scope.botId },
        data: { conversationMode: "shared", access: "selected" },
      });
      for (const change of [
        { userId: userB },
        { spaceId: space2 },
        { botId: bot2 },
        { memberUserId: userB },
      ]) {
        await db.prisma.routine.update({ where: { id: routine.id }, data: change });
        expect(await check()).toBeNull();
        await db.prisma.routine.update({
          where: { id: routine.id },
          data: { ...scope, memberUserId: null },
        });
      }
      await db.prisma.bot.update({ where: { id: scope.botId }, data: { userId: userB } });
      expect(await check()).toBeNull();
      await db.prisma.bot.update({ where: { id: scope.botId }, data: { userId: userA } });
      await db.prisma.member.update({ where: { id: userA }, data: { role: "guest" } });
      try {
        expect(await check()).toBeNull();
      } finally {
        await db.prisma.member.update({ where: { id: userA }, data: { role: "member" } });
      }
      await db.prisma.run.update({
        where: { taskId: dbRun.taskId },
        data: { prompt: `${dbRun.prompt} external` },
      });
      expect(await check()).toBeNull();
      await db.prisma.run.update({
        where: { taskId: dbRun.taskId },
        data: { prompt: dbRun.prompt, routinePromptLength: null },
      });
      expect(await check()).toBeNull();
      await db.prisma.run.update({
        where: { taskId: dbRun.taskId },
        data: { routinePromptSnapshot: true },
      });
      expect(await check()).toBe("shell");
    });
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () => {
      const rule = { ...scope, actionKind: "browser_act" as const, site, company: "Officina Luna" };
      expect(await hasFreefallAllowRule(db.prisma, rule)).toBe(true);
      await removeFreefallAllowRule(db.prisma, rule);
    });
  });

  it("downgrades a pending card when a channel post reaches the same bot thread", async () => {
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      await db.prisma.$transaction(async (tx) => {
        const thread = await tx.thread.create({
          data: { spaceId: space1, botId: bot1, userId: userA },
        });
        const scope = { spaceId: space1, botId: bot1, userId: userA };
        selectBot(scope);
        const data = { ...scope, threadId: thread.id, status: "waiting_input" };
        const sourceMessage = await tx.message.create({
          data: { threadId: thread.id, seq: 0, role: "user", authorUserId: userA, blocks: [] },
        });
        const row = await tx.run.create({
          data: { ...data, trigger: "user", prompt: "test", sourceMessageId: sourceMessage.id },
        });
        await markPilotRuns(tx, Prisma.sql`r.id = ${row.id}`);
        const run = { ...row, sourceMessage, thread };
        const shell = { kind: "shell", request: { command: "ls" } };
        expect(await answerKind(tx, run, shell)).toBe("shell");
        await tx.message.create({
          data: {
            threadId: thread.id,
            role: "user",
            seq: 1,
            blocks: [{ kind: "channel_message", channelId: "channel", text: "hello" }],
          },
        });
        expect(await answerKind(tx, run, shell)).toBeNull();
      });
    });
  });

  it("isolates temporary grants, expires them by server time and revokes only the intended grant", async () => {
    const { scope, site, card, answer, readKey } = await proposal("allow");
    const { runId, approvalEffectId: grantId } = card;
    expect(await answer("ten_minutes")).toBe(true);
    const target = await runAsTenant(scope, readKey);
    const check = () => temporaryGrantApplies(db.prisma, { ...scope, runId }, target);
    await runAsTenant(scope, async () => {
      expect(await check()).toBe(true);
      expect(await temporaryGrants(db.prisma, scope)).toMatchObject([{ grantId, site }]);
    });
    for (const viewer of [
      { spaceId: space1, userId: userB },
      { spaceId: space2, userId: userA },
    ]) {
      await runAsTenant(viewer, async () => {
        expect(await check()).toBe(false);
        await stopTemporaryGrant(db.prisma, scope, grantId);
      });
    }
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      expect(await check()).toBe(true);
      await db.prisma
        .$executeRaw`UPDATE secondfire_freefall_temporary SET created_at=now()-interval '10 minutes' WHERE grant_id=${grantId}`;
      expect(await check()).toBe(false);
      await stopTemporaryGrant(db.prisma, scope, grantId);
      expect(
        await db.prisma
          .$queryRaw`SELECT 1 FROM secondfire_freefall_temporary WHERE grant_id=${grantId}`,
      ).toEqual([]);
    });
  });

  it("enforces RLS isolation across users, spaces, and bots, and supports revocation", async () => {
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      await db.prisma.$transaction((tx) =>
        saveFreefallAllowRule(tx, {
          spaceId: space1,
          userId: userA,
          botId: bot1,
          actionKind: "browser_navigate",
          site: "https://example.test",
        }),
      );
      expect(
        await hasFreefallAllowRule(db.prisma, {
          spaceId: space1,
          userId: userA,
          botId: bot1,
          actionKind: "browser_navigate",
          site: "https://example.test",
        }),
      ).toBe(true);
      expect(
        await hasFreefallAllowRule(db.prisma, {
          spaceId: space1,
          userId: userA,
          botId: bot2,
          actionKind: "browser_navigate",
          site: "https://example.test",
        }),
      ).toBe(false);
      expect(
        await listFreefallAllowRules(db.prisma, { spaceId: space1, userId: userA }),
      ).toMatchObject([
        {
          botId: bot1,
          botName: "Ada",
          actionKind: "browser_navigate",
          site: "https://example.test",
        },
      ]);
    });

    // Another user in the same Space cannot see or delete userA's rule under RLS.
    await runAsTenant({ spaceId: space1, userId: userB }, async () => {
      const leaked = await db.prisma.$queryRaw<{ bot_id: string }[]>`
        SELECT bot_id, sites FROM secondfire_freefall_allow_rules
      `;
      expect(leaked).toEqual([]);
      await removeFreefallAllowRule(db.prisma, {
        spaceId: space1,
        userId: userA,
        botId: bot1,
        actionKind: "browser_navigate",
        site: "https://example.test",
      });
    });

    // Another Space for the same user cannot see space1's rule under RLS.
    await runAsTenant({ spaceId: space2, userId: userA }, async () => {
      const leaked = await db.prisma.$queryRaw<{ bot_id: string }[]>`
        SELECT bot_id, sites FROM secondfire_freefall_allow_rules
      `;
      expect(leaked).toEqual([]);
    });

    // userA's rule is still present and can be revoked by userA.
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      expect(
        await hasFreefallAllowRule(db.prisma, {
          spaceId: space1,
          userId: userA,
          botId: bot1,
          actionKind: "browser_navigate",
          site: "https://example.test",
        }),
      ).toBe(true);
      await removeFreefallAllowRule(db.prisma, {
        spaceId: space1,
        userId: userA,
        botId: bot1,
        actionKind: "browser_navigate",
        site: "https://example.test",
      });
      expect(
        await hasFreefallAllowRule(db.prisma, {
          spaceId: space1,
          userId: userA,
          botId: bot1,
          actionKind: "browser_navigate",
          site: "https://example.test",
        }),
      ).toBe(false);
    });
  });

  it("never reuses a grant for another company or an unmanaged browser at the same origin", async () => {
    const scope = {
      spaceId: space1,
      userId: userA,
      botId: bot1,
      actionKind: "browser_act" as const,
      site: "https://records.example.test",
    };
    const company = { ...scope, company: "Officina Luna" };
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      await saveFreefallAllowRule(db.prisma, company);
      expect(await hasFreefallAllowRule(db.prisma, company)).toBe(true);
      expect(await hasFreefallAllowRule(db.prisma, { ...scope, company: "Officina Sole" })).toBe(
        false,
      );
      expect(await hasFreefallAllowRule(db.prisma, scope)).toBe(false);
      expect(await listFreefallAllowRules(db.prisma, scope)).toContainEqual(
        expect.objectContaining({ site: scope.site }),
      );
      await removeFreefallAllowRule(db.prisma, scope);
      expect(await hasFreefallAllowRule(db.prisma, company)).toBe(false);
    });
  });

  it("keeps exact origins separate and hides scoped grants from legacy workers", async () => {
    const scope = {
      spaceId: space1,
      userId: userA,
      botId: bot1,
      actionKind: "browser_act" as const,
    };
    const first = { ...scope, site: "https://EXAMPLE.test:443/a" };
    const other = { ...scope, site: "https://example.test:9443" };
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      await saveFreefallAllowRule(db.prisma, first);
      await saveFreefallAllowRule(db.prisma, { ...scope, site: "https://example.test/b" });
      await saveFreefallAllowRule(db.prisma, other);
      expect(await listFreefallAllowRules(db.prisma, scope)).toMatchObject([
        { site: "https://example.test" },
        { site: other.site },
      ]);
      expect(await hasFreefallAllowRule(db.prisma, scope)).toBe(false);
      expect(
        await hasFreefallAllowRule(db.prisma, { ...scope, site: "https://sub.example.test" }),
      ).toBe(false);
      await db.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.freefall_site_aware','',true)`;
        expect(await tx.$queryRaw`SELECT sites FROM secondfire_freefall_allow_rules`).toEqual([]);
      });
    });
    await runAsTenant({ spaceId: space1, userId: userB }, async () => {
      await removeFreefallAllowRule(db.prisma, first);
      expect(await db.prisma.$queryRaw`SELECT sites FROM secondfire_freefall_allow_rules`).toEqual(
        [],
      );
    });
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      expect(await hasFreefallAllowRule(db.prisma, first)).toBe(true);
      await removeFreefallAllowRule(db.prisma, first);
      expect(await hasFreefallAllowRule(db.prisma, first)).toBe(false);
      expect(await hasFreefallAllowRule(db.prisma, other)).toBe(true);
      await saveFreefallAllowRule(db.prisma, first);
      await expect(
        removeFreefallAllowRule(db.prisma, { ...scope, site: "invalid" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await hasFreefallAllowRule(db.prisma, first)).toBe(true);
      await removeFreefallAllowRule(db.prisma, scope);
      expect(await hasFreefallAllowRule(db.prisma, first)).toBe(false);
      expect(await hasFreefallAllowRule(db.prisma, other)).toBe(false);
    });
  });

  it("refuses saving and hides rules when allowPermanentApprovals is false", async () => {
    await runAsSystem("disable allowPermanentApprovals", async () => {
      await db.prisma.organization.update({
        where: { id: orgId },
        data: { allowPermanentApprovals: false },
      });
    });
    try {
      await runAsTenant({ spaceId: space1, userId: userA }, async () => {
        await expect(
          db.prisma.$transaction((tx) =>
            saveFreefallAllowRule(tx, {
              spaceId: space1,
              userId: userA,
              botId: bot1,
              actionKind: "shell",
            }),
          ),
        ).rejects.toBeInstanceOf(OrganizationApprovalError);
        expect(await listFreefallAllowRules(db.prisma, { spaceId: space1, userId: userA })).toEqual(
          [],
        );
      });
    } finally {
      await runAsSystem("re-enable allowPermanentApprovals", async () => {
        await db.prisma.organization.update({
          where: { id: orgId },
          data: { allowPermanentApprovals: true },
        });
      });
    }
  });

  it("enforces CHECK on action_kind and cascades on bot and membership deletion", async () => {
    const tempBot = `ff-tempbot-${suffix}`;
    await runAsSystem("seed temp bot and verify check + cascade", async () => {
      await db.prisma.bot.create({
        data: { id: tempBot, spaceId: space1, userId: userB, name: "Temp", color: "#4F5BD5" },
      });
      await expect(
        db.prisma.$executeRaw`
          INSERT INTO secondfire_freefall_allow_rules (space_id, user_id, bot_id, action_kind)
          VALUES (${space1}, ${userB}, ${tempBot}, 'schedule_create')
        `,
      ).rejects.toThrow();

      await saveFreefallAllowRule(db.prisma, {
        spaceId: space1,
        userId: userB,
        botId: tempBot,
        actionKind: "shell",
      });
      await db.prisma.bot.delete({ where: { id: tempBot } });
      const afterBotDelete = await db.prisma.$queryRaw<{ bot_id: string }[]>`
        SELECT bot_id FROM secondfire_freefall_allow_rules WHERE bot_id = ${tempBot}
      `;
      expect(afterBotDelete).toEqual([]);

      await saveFreefallAllowRule(db.prisma, {
        spaceId: space1,
        userId: userB,
        botId: bot2,
        actionKind: "write_file",
      });
      await db.prisma.spaceMember.delete({
        where: { spaceId_userId: { spaceId: space1, userId: userB } },
      });
      const afterLeave = await db.prisma.$queryRaw<{ bot_id: string }[]>`
        SELECT bot_id, sites FROM secondfire_freefall_allow_rules
        WHERE space_id = ${space1} AND user_id = ${userB}
      `;
      expect(afterLeave).toEqual([]);
    });
  });
  it("saves Pilot per bot for its manager, on any bot of the space, without a server list", async () => {
    const botId = randomUUID();
    const bot = { spaceId: space1, botId };
    await runAsSystem("create a bot for the Pilot choice", () =>
      db.prisma.bot.create({
        data: { id: botId, spaceId: space1, userId: userA, name: "Elsa", color: "#4F5BD5" },
      }),
    );
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    const owner = { spaceId: space1, userId: userA };
    const off = { botId, on: false, working: false, unconfirmedComputerId: null };
    expect(await readPilot(db.prisma, owner, botId)).toEqual({
      ...off,
      admitted: true,
      ownComputer: false,
    });
    // A bot nobody turned on is not under Pilot's rules: it keeps its normal tools.
    const ruled = () => runAsTenant(owner, () => underPilot(db.prisma, bot));
    expect(await ruled()).toBe(false);
    await expect(
      setPilot(db.prisma, { spaceId: space1, userId: userB }, botId, true),
    ).rejects.toThrow("Only the bot's owner");
    // Stop turns a Pilot computer off, so Pilot needs a private computer of this bot first.
    await expect(setPilot(db.prisma, owner, botId, true)).rejects.toThrow("Private per bot");
    const computerId = randomUUID();
    await runAsSystem("give the Pilot bot a private computer", async () => {
      await db.prisma.computer.create({
        data: {
          id: computerId,
          spaceId: space1,
          userId: userA,
          kind: "docker",
          scope: "dedicated",
          scopeKey: `bot:${botId}`,
          homeKey: botId,
        },
      });
      await db.prisma.bot.update({ where: { id: botId }, data: { computerId } });
    });
    expect(await setPilot(db.prisma, owner, botId, true)).toMatchObject({ on: true });
    expect(await ruled()).toBe(true);
    const read = (scope: { spaceId: string; userId: string }) =>
      runAsTenant(scope, () => pilotOn(db.prisma, { ...bot, userId: scope.userId }));
    expect(await read({ spaceId: space1, userId: userA })).toBe(true);
    // Row security keeps the choice inside its space.
    expect(await read({ spaceId: space2, userId: userA })).toBe(false);
    await runAsSystem("archive the Pilot bot", () =>
      db.prisma.bot.update({ where: { id: botId }, data: { archivedAt: new Date() } }),
    );
    expect(await read({ spaceId: space1, userId: userA })).toBe(false);
    await runAsSystem("restore the Pilot bot", () =>
      db.prisma.bot.update({ where: { id: botId }, data: { archivedAt: null } }),
    );
    // The installation stopped offering Pilot: nobody turns it on, and off still works.
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "0");
    expect(await read({ spaceId: space1, userId: userA })).toBe(false);
    await expect(setPilot(db.prisma, owner, botId, true)).rejects.toThrow("does not offer Pilot");
    expect(await setPilot(db.prisma, owner, botId, false)).toEqual({
      ...off,
      admitted: false,
      ownComputer: true,
    });
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    expect(await ruled()).toBe(false);
  });
  it("checks a bot's computer for a guest only while Pilot is off", async () => {
    const { scope } = await proposal("allow");
    vi.stubEnv("SECONDFIRE_FREEFALL_TARGETS", "");
    const allowed = () => runAsTenant(scope, () => pilotWatchAllowed(db.prisma, scope));
    expect(await allowed()).toBe(true);
    const role = (value: string) =>
      runAsSystem("change the person's role", () =>
        db.prisma.member.update({ where: { id: userA }, data: { role: value } }),
      );
    // Someone else owns the bot, so Pilot stays on for it.
    await runAsSystem("give the bot to someone else", () =>
      db.prisma.bot.update({ where: { id: scope.botId }, data: { userId: userB } }),
    );
    await role("guest");
    try {
      expect(await allowed()).toBe(false);
      await setPilot(db.prisma, { spaceId: space1, userId: userB }, scope.botId, false);
      expect(await allowed()).toBe(true);
    } finally {
      await role("member");
    }
  });
  it("refuses every positive answer to a card asked before Pilot was turned on again", async () => {
    const { answer, scope, card } = await proposal("allow");
    await runAsTenant(scope, () =>
      rememberPilotConfirmation(db.prisma, { ...scope, id: card.runId }, card.approvalEffectId),
    );
    const owner = { spaceId: space1, userId: userA };
    await setPilot(db.prisma, owner, scope.botId, false);
    await setPilot(db.prisma, owner, scope.botId, true);
    for (const choice of ["allow", "ten_minutes", "always"])
      expect(await answer(choice)).toBe(false);
    expect(await answer("deny")).toBe(true);
    const saved = await runAsSystem(
      "read saved permissions",
      () =>
        db.prisma.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM secondfire_freefall_allow_rules
        WHERE space_id = ${space1} AND bot_id = ${scope.botId}
      `,
    );
    expect(saved).toEqual([{ n: 0 }]);
  });
  it("records a confirmation only for the bot, person and activation that asked it", async () => {
    const { scope, card } = await proposal("allow");
    const effectId = card.approvalEffectId;
    const otherBot = randomUUID();
    await runAsSystem("turn Pilot on for another bot in the space", async () => {
      await db.prisma.bot.create({
        data: { id: otherBot, spaceId: space1, userId: userA, name: "Nora", color: "#4F5BD5" },
      });
      await turnOn(space1, otherBot);
    });
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", JSON.stringify([{ spaceId: space1, botId: otherBot }]));
    const remember = (run: typeof scope) =>
      runAsTenant(run, () =>
        rememberPilotConfirmation(db.prisma, { ...run, id: card.runId }, effectId),
      );
    const refused = /row-level security/;
    await expect(remember({ ...scope, botId: otherBot })).rejects.toThrow(refused);
    await expect(remember({ ...scope, userId: userB })).rejects.toThrow(refused);
    const owner = { spaceId: space1, userId: userA };
    await setPilot(db.prisma, owner, scope.botId, false);
    await setPilot(db.prisma, owner, scope.botId, true);
    // The action was proposed before this activation.
    await expect(remember(scope)).rejects.toThrow(refused);
  });
  it("saves no permission while Pilot is being turned off", async () => {
    const { answer, scope } = await proposal("allow");
    const locked = deferred();
    const release = deferred();
    const off = runAsSystem("turn Pilot off while an answer arrives", () =>
      db.prisma.$transaction(
        async (tx) => {
          await lockPilot(tx, scope, "switch");
          await tx.$executeRaw`
            DELETE FROM secondfire_pilot_bots WHERE space_id = ${space1} AND bot_id = ${scope.botId}
          `;
          locked.resolve();
          await release.promise;
        },
        { timeout: 30_000 },
      ),
    );
    await locked.promise;
    let answered = false;
    const reply = answer("ten_minutes").finally(() => {
      answered = true;
    });
    // The answer either finishes or waits for the switch; only then can it commit.
    await pollUntil(async () => answered || (await waitingForPilot()), {
      intervalMs: 20,
      timeoutMs: 5_000,
      waitingFor: "the answer to reach Pilot",
    });
    release.resolve();
    await off;
    expect(await reply).toBe(false);
  });
  it("turns Pilot off only after an answer in progress commits", async () => {
    const { scope } = await proposal("allow");
    const owner = { spaceId: space1, userId: userA };
    const locked = deferred();
    const release = deferred();
    const answering = runAsSystem("hold an answer open", () =>
      db.prisma.$transaction(
        async (tx) => {
          await lockPilot(tx, scope, "answer");
          locked.resolve();
          await release.promise;
        },
        { timeout: 30_000 },
      ),
    );
    await locked.promise;
    const off = setPilot(db.prisma, owner, scope.botId, false);
    await pollUntil(waitingForPilot, {
      intervalMs: 20,
      timeoutMs: 5_000,
      waitingFor: "the Pilot switch to wait for the answer",
    });
    expect(await runAsTenant(owner, () => pilotOn(db.prisma, scope))).toBe(true);
    release.resolve();
    await answering;
    expect(await off).toMatchObject({ on: false });
  });
  it("finishes an answer, a Pilot switch and a bot removal arriving together", async () => {
    const { answer, scope } = await proposal("allow");
    const owner = { spaceId: space1, userId: userA };
    await setPilot(db.prisma, owner, scope.botId, false);
    const waiting = async () => {
      const [row] = await db.prisma.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted
      `;
      return row!.n > 0;
    };
    const poll = (check: () => Promise<boolean>, waitingFor: string) =>
      pollUntil(check, { intervalMs: 20, timeoutMs: 5_000, waitingFor });
    const locked = deferred();
    const release = deferred();
    // Removing a bot locks its row first, then deletes its chat.
    const removal = runAsSystem("remove the bot while others act on it", () =>
      db.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM bots WHERE id = ${scope.botId} FOR UPDATE`;
          locked.resolve();
          await release.promise;
          await tx.$executeRaw`DELETE FROM bots WHERE id = ${scope.botId}`;
        },
        { timeout: 30_000 },
      ),
    );
    await locked.promise;
    const switching = setPilot(db.prisma, owner, scope.botId, true);
    await poll(waiting, "the Pilot switch to wait for the bot");
    let answered = false;
    const reply = answer("ten_minutes").finally(() => {
      answered = true;
    });
    await poll(async () => answered || (await waitingForPilot()), "the answer to settle or wait");
    release.resolve();
    const [replied, switched, removed] = await Promise.allSettled([reply, switching, removal]);
    expect(removed.status).toBe("fulfilled");
    expect(replied).toEqual({ status: "fulfilled", value: false });
    expect(switched).toMatchObject({ status: "rejected", reason: expect.any(IsolationError) });
    const saved = await runAsSystem(
      "read permissions after the removal",
      () =>
        db.prisma.$queryRaw<{ n: number }[]>`
        SELECT (SELECT count(*) FROM secondfire_freefall_allow_rules WHERE bot_id = ${scope.botId})::int
          + (SELECT count(*) FROM secondfire_freefall_temporary WHERE bot_id = ${scope.botId})::int AS n
      `,
    );
    expect(saved).toEqual([{ n: 0 }]);
  });
  it("accepts one yes and no standing yes for a reply to an outside contact without the lab", async () => {
    const ask = async (value: string) => {
      const scope = { spaceId: space1, userId: userA, botId: randomUUID() };
      const card = await runAsSystem("prepare a reply to an outside contact", async () => {
        await db.prisma.bot.create({
          data: { id: scope.botId, spaceId: space1, userId: userA, name: "Rina", color: "#4F5BD5" },
        });
        const thread = await db.prisma.thread.create({ data: { ...scope, nextMessageSeq: 1 } });
        const run = await db.prisma.run.create({
          data: {
            ...scope,
            threadId: thread.id,
            status: "waiting_input",
            prompt: "Fixture",
            trigger: "messaging",
          },
        });
        const effect = await db.prisma.externalEffect.create({
          data: {
            spaceId: space1,
            runId: run.id,
            kind: "reply_business_chat",
            status: "intended",
            idempotencyKey: randomUUID(),
            request: { to: "Example Person", message: "Hello" },
          },
        });
        const message = await db.prisma.message.create({
          data: {
            threadId: thread.id,
            role: "bot",
            runId: run.id,
            seq: 0,
            blocks: [
              {
                kind: "ask",
                approvalEffectId: effect.id,
                text: "Send the reply?",
                status: "pending",
                actions: [
                  { id: "allow", label: "Allow" },
                  { id: "always", label: "Always allow" },
                  { id: "deny", label: "Deny" },
                ],
              },
            ],
          },
        });
        return { threadId: thread.id, runId: run.id, messageId: message.id, effectId: effect.id };
      });
      const { effectId, ...target } = card;
      const answered = await runAsTenant({ spaceId: space1, userId: userA }, () =>
        answerRunInput(db.prisma, {
          ...target,
          spaceId: space1,
          answeredByUserId: userA,
          answer: value,
        }),
      );
      const status = await runAsSystem("read the reply effect", () =>
        db.prisma.externalEffect.findUniqueOrThrow({ where: { id: effectId } }),
      ).then((effect) => effect.status);
      return { answered, status };
    };
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "0");
    expect(await ask("always")).toEqual({ answered: false, status: "intended" });
    expect(await ask("allow")).toEqual({ answered: true, status: "approved" });
  });
  it("ties each confirmation to one Pilot activation", async () => {
    const { scope, card } = await proposal("allow");
    const run = { ...scope, id: card.runId };
    const owner = { spaceId: space1, userId: userA };
    const effect = await runAsSystem("read the proposed effect", () =>
      db.prisma.externalEffect.findUniqueOrThrow({
        where: { id: card.approvalEffectId },
        select: { id: true, createdAt: true },
      }),
    );
    const valid = () =>
      runAsSystem("check the confirmation", () => pilotConfirmationValid(db.prisma, run, effect));
    // The worker records it while it runs for the space, not as the system.
    await runAsTenant(scope, () => rememberPilotConfirmation(db.prisma, run, effect.id));
    const recorded = await runAsTenant(
      scope,
      () =>
        db.prisma.$queryRaw<{ activation: string }[]>`
          SELECT activation FROM secondfire_pilot_confirmations WHERE effect_id = ${effect.id}
        `,
    );
    expect(recorded).toHaveLength(1);
    expect(await valid()).toBe(true);
    await setPilot(db.prisma, owner, scope.botId, false);
    await setPilot(db.prisma, owner, scope.botId, true);
    expect(await valid()).toBe(false);
    // An unrecorded confirmation older than this activation is refused as well.
    await runAsSystem(
      "forget the record",
      () =>
        db.prisma
          .$executeRaw`DELETE FROM secondfire_pilot_confirmations WHERE effect_id = ${effect.id}`,
    );
    expect(await valid()).toBe(false);
    // The manager check comes before the list, so others learn nothing about it.
    vi.stubEnv("SECONDFIRE_FREEFALL_TARGETS", "[]");
    await expect(
      setPilot(db.prisma, { spaceId: space1, userId: userB }, scope.botId, true),
    ).rejects.toThrow("Only the bot's owner");
  });
});
