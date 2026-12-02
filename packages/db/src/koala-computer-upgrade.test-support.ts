import type { Client } from "pg";
import { expect } from "vitest";

/** Verify both the preserved November disk and its empty replacement with a distinct physical home. */
export async function upgradedComputerSnapshot<T extends { computers: Record<string, unknown>[] }>(
  db: Client,
  before: T,
) {
  expect(before.computers).toHaveLength(1);
  const former = before.computers[0]!;
  const replacement = (
    await db.query<{ id: string }>(
      `SELECT id FROM computers WHERE "scopeKey"=$1 AND NOT "koalaQuarantined"
    AND "providerRef" IS NULL AND "koalaBaseId" IS NULL`,
      [former.scopeKey],
    )
  ).rows;
  expect(replacement).toHaveLength(1);
  const id = replacement[0]!.id;
  expect(id).not.toBe(former.id);
  expect(
    (
      await db.query(
        `SELECT "koalaQuarantined", "controlHolder", "controlLeaseId" FROM computers WHERE id=$1`,
        [former.id],
      )
    ).rows,
  ).toEqual([{ koalaQuarantined: true, controlHolder: "none", controlLeaseId: null }]);
  return {
    ...before,
    computers: [
      { ...former, id: former.id, scopeKey: `koala-archive:${former.id}` },
      { ...former, id, homeKey: `new-${id}` },
    ].sort((a, b) => String(a.id).localeCompare(String(b.id))),
  };
}
