import { browserRead } from "@secondfire/core";
import { expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { runAsSystem, runAsTenant } from "../database/row-security.js";
import { browserWorkGrant, browserWorkList, revokeBrowserWork } from "./secondfire-browser-work.js";

type Scope = { spaceId: string; userId: string; botId: string };
type Prepare = (
  kind: string,
  setup: { request: { code: string } },
) => Promise<{
  card: { runId: string; messageId: string; approvalEffectId: string };
  answer(value: string, user?: string): Promise<boolean>;
  scope: Scope;
}>;

export function browserWorkCases(client: () => PrismaClient, prepare: Prepare) {
  const request = { code: 'page.read_title("https://pages.example.test")' };
  const read = browserRead("browser_run", request)!;
  const worker = { workerId: "test-worker", fence: 3 };
  async function setup() {
    const db = client();
    const { card, scope, answer } = await prepare("browser_run", { request });
    const where = { id: card.runId };
    await runAsSystem("set up a read card", () =>
      db.message.update({
        where: { id: card.messageId },
        data: {
          blocks: [
            {
              kind: "ask",
              status: "pending",
              browserWork: true,
              text: read.text,
              approvalEffectId: card.approvalEffectId,
              actions: [
                { id: "allow", label: "Allow once" },
                { id: "deny", label: "Deny" },
              ],
            },
          ],
        },
      }),
    );
    const start = () =>
      runAsSystem("resume the same browser job", () =>
        db.run.update({
          where,
          data: {
            status: "running",
            leaseOwner: worker.workerId,
            leaseFence: worker.fence,
            leaseExpiresAt: new Date(Date.now() + 60_000),
          },
        }),
      );
    return { db, card, scope, answer, start, where };
  }

  it("browser work serializes answers, survives a pause and checks all scope keys and the lease", async () => {
    const { db, card, scope, answer, start, where } = await setup();
    expect(await Promise.all([answer("browser_work"), answer("browser_work")])).toEqual(
      expect.arrayContaining([true, false]),
    );
    const run = await start();
    await runAsTenant(scope, async () => {
      const message = await db.message.findUniqueOrThrow({ where: { id: card.messageId } });
      expect(message.blocks).toMatchObject([{ answer: "Allowed for this job" }]);
      const current = () => browserWorkGrant(db, run, read, worker);
      expect(await current()).toBe(card.approvalEffectId);
      expect(await browserWorkList(db, scope)).toMatchObject([
        { grantId: card.approvalEffectId, site: read.site },
      ]);
      const parallel = await db.run.create({
        data: {
          ...scope,
          threadId: run.threadId,
          trigger: "user",
          prompt: "Prova",
          status: "running",
          leaseOwner: worker.workerId,
          leaseFence: worker.fence,
          leaseExpiresAt: run.leaseExpiresAt,
        },
      });
      for (const field of ["spaceId", "userId", "botId", "id"]) {
        expect(
          await browserWorkGrant(db, { ...run, [field]: parallel.id }, read, worker),
        ).toBeUndefined();
      }
      expect(await browserWorkGrant(db, run, read, { ...worker, fence: 4 })).toBeUndefined();
      for (const code of [
        'page.read_text("https://pages.example.test")',
        'page.read_title("https://other.example.test")',
      ]) {
        expect(
          await browserWorkGrant(db, run, browserRead("browser_run", { code })!, worker),
        ).toBeUndefined();
      }
      await db.run.update({ where, data: { status: "waiting_input" } });
      expect(await current()).toBeUndefined();
      await db.run.update({ where, data: { status: "running" } });
      expect(await current()).toBe(card.approvalEffectId);
      expect(
        await revokeBrowserWork(db, { ...scope, botId: parallel.id }, card.approvalEffectId),
      ).toBe(0);
      expect(await revokeBrowserWork(db, scope, card.approvalEffectId)).toBe(1);
      expect(await current()).toBeUndefined();
    });
  });
  it.each(["cancelled", "completed", "expired"])("browser work ends when %s", async (status) => {
    const { db, scope, answer, start, where } = await setup();
    expect(await answer("browser_work")).toBe(true);
    const run = await start();
    await runAsTenant(scope, async () => {
      expect(await browserWorkGrant(db, run, read, worker)).toBeTruthy();
      if (status === "expired")
        await db.$executeRaw`UPDATE secondfire_freefall_temporary SET created_at=clock_timestamp()-interval '31 minutes' WHERE run_id=${run.id}`;
      else await db.run.update({ where, data: { status, completedAt: new Date() } });
      expect(await browserWorkGrant(db, run, read, worker)).toBeUndefined();
      expect(await browserWorkList(db, scope)).toEqual([]);
    });
  });
  it("browser work rejects an old card and preserves a single yes", async () => {
    const old = await prepare("browser_run", { request });
    expect(await old.answer("browser_work")).toBe(false);
    const { db, scope, answer } = await setup();
    expect(await answer("allow")).toBe(true);
    expect(await runAsTenant(scope, () => browserWorkList(db, scope))).toEqual([]);
  });
}
