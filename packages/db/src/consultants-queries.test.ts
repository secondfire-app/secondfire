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

it("limits recipient memberships to share creators and filters the page company", async () => {
  const member = { role: "owner" };
  const db = {
    consultantAccount: { findUnique: vi.fn(async () => null) },
    spaceMember: {
      findUnique: vi.fn(async () => member),
      findMany: vi.fn(async () => [{ userId: "creator" }]),
    },
    consultantAssignment: {
      findMany: vi.fn(async () => [
        {
          consultantId: "consultant",
          consultant: {
            user: { name: "Giulia", email: "giulia@example.test" },
            firm: "",
            profession: "",
          },
          shares: [{ pageId: "shared", page: { userId: "creator" } }],
        },
      ]),
    },
  };
  const people = await createConsultantService(db as never).listConsultants({
    spaceId: "company",
    userId: "owner",
    email: "owner@example.test",
    isDeploymentOwner: false,
  });
  expect(people[0]?.documents).toBe(1);
  expect(db.consultantAssignment.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      include: expect.objectContaining({
        shares: {
          where: { removedAt: null, page: { spaceId: "company" } },
          select: { pageId: true, page: { select: { userId: true } } },
        },
      }),
    }),
  );
  expect(db.spaceMember.findMany).toHaveBeenCalledExactlyOnceWith({
    where: { spaceId: "company", userId: { in: ["creator"] } },
    select: { userId: true },
  });
});
