import { expect, it, vi } from "vitest";
import { createConsultantService } from "./consultants.js";

it("aggregates list comment statistics in a fixed number of queries for many shares", async () => {
  const at = new Date("2026-11-15T12:00:00Z");
  const shares = Array.from({ length: 100 }, (_, index) => ({
    id: `share-${index}`,
    page: {
      id: `page-${index}`,
      userId: "creator",
      title: "Invented",
      updatedAt: at,
      currentVersion: 1,
      user: { name: "Creator" },
      bot: null,
    },
    sharedBy: { name: "Creator" },
  }));
  const reads = vi.fn(async () => []);
  const counts = vi.fn(async (args: { _count?: unknown }) =>
    args._count
      ? [{ shareId: "share-0", _count: { _all: 3 } }]
      : [{ shareId: "share-0", _max: { createdAt: at } }],
  );
  const db = {
    consultantAccount: { findUnique: vi.fn(async () => ({ userId: "consultant" })) },
    consultantAssignment: { findFirst: vi.fn(async () => ({})) },
    consultantShare: { findMany: vi.fn(async () => shares) },
    spaceMember: { findMany: vi.fn(async () => [{ userId: "creator" }]) },
    consultantRead: { findMany: reads },
    consultantComment: { groupBy: counts },
  };
  const result = await createConsultantService(db as never).documents("consultant", "company");
  expect(result).toHaveLength(100);
  expect(result[0]).toMatchObject({ pageId: "page-0", newComments: 3 });
  expect(reads).toHaveBeenCalledOnce();
  expect(counts).toHaveBeenCalledTimes(2);
});
