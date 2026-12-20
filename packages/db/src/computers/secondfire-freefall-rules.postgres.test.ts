import { randomUUID } from "node:crypto";
import { ALLOW_ANY_SITE_ANSWER, ANY_SITE_RULE_VALUE } from "@rakazo/contracts";
import { freefallRuleSite } from "@rakazo/core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  listApprovalRules,
  OrganizationApprovalError,
  removeApprovalRule,
} from "../bots/approval-settings.js";
import { createDb } from "../database/client.js";
import { runAsSystem, runAsTenant } from "../database/row-security.js";
import { answerRunInput } from "../threads/thread-ask.js";
import { isPrivateComputer, unassignedComputer } from "./secondfire-freefall-access.js";
import {
  answerKind,
  hasFreefallAllowRule,
  listFreefallAllowRules,
  removeFreefallAllowRule,
  saveFreefallAllowRule,
} from "./secondfire-freefall-rules.js";
import {
  saveTemporaryGrant,
  stopTemporaryGrant,
  temporaryGrantApplies,
  temporaryGrants,
} from "./secondfire-freefall-temporary.js";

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
          { id: bot1, spaceId: space1, userId: userA, name: "Ada", color: "#4F5BD5" },
          { id: bot2, spaceId: space1, userId: userA, name: "Bruno", color: "#4F5BD5" },
        ],
      });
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

  async function proposal(
    verdict: "allow" | "confirm",
    variant: "current" | "legacy" | "mismatch" | "fetch" = "current",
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
          color: "#4F5BD5",
          computerId,
        },
      });
      const thread = await db.prisma.thread.create({ data: { ...scope, nextMessageSeq: 2 } });
      const data = { ...scope, threadId: thread.id, status: "waiting_input" };
      const task = await db.prisma.task.create({ data: { ...data, prompt: "Prova D14" } });
      const run = await db.prisma.run.create({
        data: { ...data, taskId: task.id, trigger: "user" },
      });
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
                      label: "Apri scheda D14",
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
                "Apri scheda D14",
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
    const answer = (value: string, userId = userA) =>
      runAsTenant({ spaceId: space1, userId }, () =>
        answerRunInput(db.prisma, { ...card, answeredByUserId: userId, answer: value }),
      );
    return { answer, scope, card, site, computerId };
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

  it("does not grant a legacy computer permission for another person's run", async () => {
    const { answer, scope, site } = await proposal("allow", "legacy");
    expect(await answer("always", userB)).toBe(false);
    expect(await answer("always")).toBe(true);
    await runAsTenant(scope, async () => {
      const rule = { ...scope, site, actionKind: "browser_act" as const };
      expect(await hasFreefallAllowRule(db.prisma, rule)).toBe(true);
      await removeFreefallAllowRule(db.prisma, rule);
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

  it.each(["always", "ten_minutes"])(
    "saves the %s answer only for the displayed company",
    async (choice) => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
      try {
        const { answer, card, scope, site } = await proposal("allow");
        expect(await answer(choice)).toBe(true);
        expect(await answer("allow")).toBe(false);
        await runAsTenant(scope, async () => {
          const run = { ...scope, runId: card.runId };
          const rule = { ...scope, actionKind: "browser_act" as const, site };
          for (const company of ["Officina Luna", "Officina Sole", undefined]) {
            const own = company === "Officina Luna";
            expect(await hasFreefallAllowRule(db.prisma, { ...rule, company })).toBe(
              own && choice === "always",
            );
            expect(
              await temporaryGrantApplies(db.prisma, run, freefallRuleSite(site, company)),
            ).toBe(own && choice === "ten_minutes");
          }
          await removeFreefallAllowRule(db.prisma, rule);
          await stopTemporaryGrant(db.prisma, scope, card.approvalEffectId);
          expect(await hasFreefallAllowRule(db.prisma, { ...rule, company: "Officina Luna" })).toBe(
            false,
          );
          expect(
            await temporaryGrantApplies(db.prisma, run, freefallRuleSite(site, "Officina Luna")),
          ).toBe(false);
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("downgrades a pending card when a channel post reaches the same bot thread", async () => {
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      await db.prisma.$transaction(async (tx) => {
        const thread = await tx.thread.create({
          data: { spaceId: space1, botId: bot1, userId: userA },
        });
        const run = { trigger: "user", sourceMessage: { role: "user" }, thread };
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
    const scope = { spaceId: space1, botId: bot2, userId: userA };
    const target = "https://example.test";
    const grantId = randomUUID();
    const runId = await runAsSystem("create a running job", async () => {
      const thread = await db.prisma.thread.create({ data: scope });
      const data = { ...scope, threadId: thread.id, status: "running" };
      const task = await db.prisma.task.create({ data: { ...data, prompt: "test" } });
      const run = await db.prisma.run.create({
        data: { ...data, taskId: task.id, trigger: "user" },
      });
      return run.id;
    });
    const check = () => temporaryGrantApplies(db.prisma, { ...scope, runId }, target);
    await runAsTenant({ spaceId: space1, userId: userA }, async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
      try {
        await db.prisma.$transaction(async (tx) => {
          const thread = await tx.thread.findUniqueOrThrow({ where: { botId: bot2 } });
          const run = { ...scope, thread, trigger: "user", sourceMessage: { role: "user" } };
          const input = { spaceId: space1, runId, answeredByUserId: userA };
          const effect = {
            kind: "browser_act",
            id: grantId,
            request: { freefallSite: target, actions: [{ kind: "click", ref: "e1" }] },
          };
          const ask = {
            site: target,
            temporaryTarget: target,
            computerProposal: true,
            actions: [{ id: "always" }],
          };
          expect(
            await saveTemporaryGrant(tx, input, run, effect, {
              ...ask,
              temporaryTarget: "https://other.test",
            }),
          ).toBe(false);
          expect(await saveTemporaryGrant(tx, input, run, { ...effect, kind: "shell" }, ask)).toBe(
            false,
          );
          expect(await saveTemporaryGrant(tx, input, run, effect, ask)).toBe(true);
        });
      } finally {
        vi.unstubAllEnvs();
      }
      expect(await check()).toBe(true);
      expect(await temporaryGrants(db.prisma, scope)).toMatchObject([{ grantId, site: target }]);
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
});
