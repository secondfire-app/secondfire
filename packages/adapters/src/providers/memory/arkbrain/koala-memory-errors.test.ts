import type { AdapterContext, MemoryStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { MemoryStoreUnavailableError } from "../../../memory/koala-memory-errors.js";
import { RoutingMemoryStore } from "../../../memory/routing-memory-store.js";
import { withArkbrainAccess } from "./arkbrain-access.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { documentError } from "./arkbrain-documents.js";
import type { MemoryConnection } from "./organization-memory.js";

const context = { spaceId: "fixture-space", userId: "fixture-person" } as AdapterContext;
const connection = { status: "active", organization_id: "fixture-org" } as MemoryConnection;

it("distinguishes a synchronized person without a stored key from an unavailable store", async () => {
  const operation = vi.fn();
  const load = vi.fn();
  const run = (rows: unknown[]) =>
    withArkbrainAccess(
      { $queryRaw: async () => rows, secret: {} } as unknown as PrismaClient,
      { load },
      connection,
      context,
      "human",
      operation,
    );
  await expect(run([{ secret_id: null }])).rejects.toMatchObject({
    code: "MEMORY_PERSON_KEY_REQUIRED",
    kind: "UNPROCESSABLE_CONTENT",
  });
  await expect(run([])).rejects.toBeInstanceOf(MemoryStoreUnavailableError);
  expect(load).not.toHaveBeenCalled();
  expect(operation).not.toHaveBeenCalled();
});

it.each([
  ["review_requires_group", "MEMORY_REVIEW_REQUIRES_GROUP"],
  ["sensitivity_above_clearance", "MEMORY_SENSITIVITY_ABOVE_CLEARANCE"],
  ["sensitivity_raised", "MEMORY_SENSITIVITY_RAISED"],
])("maps Arkbrain %s to 422 with a stable code", (remote, code) => {
  expect(() => documentError(new ArkbrainRequestError(422, undefined, remote))).toThrow(
    expect.objectContaining({ kind: "UNPROCESSABLE_CONTENT", code }),
  );
});

it("refuses writes while memory is moving before invoking either store", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  try {
    const prisma = {
      $queryRaw: async () => [{ ...connection, status: "migrating" }],
    } as unknown as PrismaClient;
    const commit = vi.fn();
    const store = new RoutingMemoryStore({ commit } as unknown as MemoryStore, prisma, {
      load: vi.fn(),
    });
    await expect(
      store.commit({ scope: "user", path: "MEMORY.md", content: "Fixture" }, context),
    ).rejects.toMatchObject({
      kind: "UNPROCESSABLE_CONTENT",
      code: "MEMORY_TRANSFER_IN_PROGRESS",
    });
    expect(commit).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
