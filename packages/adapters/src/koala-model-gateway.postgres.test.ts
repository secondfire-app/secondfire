import { randomUUID } from "node:crypto";
import { createDb, provisionMessagingIdentity, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { koalaGateway } from "./koala-model-gateway.js";

const enabled = process.env.VERIFY_DATABASE === "1" && !!process.env.DATABASE_URL;
describe.skipIf(!enabled)("model decisions through the restricted PostgreSQL login", () => {
  const prefix = randomUUID();
  let db: ReturnType<typeof createDb>;
  type Identity = { spaceId: string; userId: string; botId: string };
  let first: Identity;
  let second: Identity;
  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    const make = (label: string) =>
      runAsSystem("invented model gateway actors", () =>
        provisionMessagingIdentity(db.prisma, {
          provider: "email",
          address: `${label}-${prefix}@example.test`,
        }),
      );
    first = await make("first");
    second = await make("second");
  });
  afterAll(async () => {
    await runAsSystem("remove invented gateway decisions", async () => {
      await db.prisma.$executeRaw`DELETE FROM koala_model_decisions WHERE purpose=${prefix}`;
      for (const actor of [first, second])
        if (actor) await db.prisma.user.deleteMany({ where: { id: actor.userId } });
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });
  it("audits admission and denial independently of the caller, bars cross-space reads and tenant edits", async () => {
    const gate = koalaGateway(db.prisma);
    const select = () =>
      db.prisma.$queryRaw<
        { id: string; outcome: string; dataClass: string; inputTokens: bigint; costUsd: unknown }[]
      >`SELECT * FROM koala_model_decisions WHERE purpose=${prefix} ORDER BY outcome`;
    const call = {
      ...first,
      provider: "invented-speech",
      model: "asr",
      method: "api-key" as const,
      operation: "transcription" as const,
      endpoint: "http://[::1]/v1",
      purpose: prefix,
    };
    const send = vi.fn(async () => "synthetic content");
    await runAsTenant(first, () =>
      gate.call(call, send, () => ({ inputTokens: 3, outputTokens: 1, costUsd: 0 })),
    );
    await expect(
      runAsTenant(first, () => gate.call({ ...call, userId: undefined }, send)),
    ).rejects.toThrow("identità mancante");
    expect(send).toHaveBeenCalledTimes(1);
    const log = await runAsSystem("verify synthetic decisions", select);
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({
      dataClass: "non classificato",
      usedModel: "asr",
      outcome: "completed",
      destination: "locale",
      inputTokens: 3n,
      outputTokens: 1n,
    });
    expect(log[1]).toMatchObject({
      usedModel: null,
      outcome: "denied",
      reason: "identità mancante",
    });
    expect(await runAsTenant(second, select)).toEqual([]);
    expect(await runAsTenant({ ...second, userId: first.userId }, select)).toEqual([]);
    expect(await runAsTenant(first, select)).toContainEqual(
      expect.objectContaining({ id: log[0]!.id }),
    );
    expect(
      await runAsTenant(
        first,
        () => db.prisma.$executeRaw`DELETE FROM koala_model_decisions WHERE id=${log[0]!.id}`,
      ),
    ).toBe(0);
    expect(
      await runAsTenant(
        first,
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_model_decisions SET outcome='failed' WHERE id=${log[0]!.id}`,
      ),
    ).toBe(0);
    await expect(
      runAsTenant(
        first,
        () =>
          db.prisma
            .$executeRaw`INSERT INTO koala_model_decisions SELECT * FROM koala_model_decisions WHERE id=${log[0]!.id}`,
      ),
    ).rejects.toThrow(/row.level security|42501/i);
  });
});
