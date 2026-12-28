import type { PrismaClient } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import { protectedOutboundSource } from "./secondfire-outbound-source.js";

afterEach(() => vi.unstubAllEnvs());

/** The query text, including nested SQL fragments the tag receives as values. */
function queryText(strings: readonly string[], values: unknown[]) {
  const nested = values.flatMap((value) =>
    value && typeof value === "object" && "strings" in value
      ? (value as { strings: string[] }).strings
      : [],
  );
  return [...strings, ...nested].join("?");
}

function database(restricted: boolean) {
  const queries: string[] = [];
  const prisma = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      queries.push(queryText(strings, values));
      return [{ restricted }];
    }),
  } as unknown as PrismaClient;
  return { prisma, queries };
}

it("holds a reply from a chat that is Reserved through a document, not only a memory mark", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { prisma, queries } = database(true);

  await expect(protectedOutboundSource(prisma, "fixture-message")).resolves.toBe(true);
  const [query] = queries;
  expect(query).toContain("secondfire_restricted_memory_threads");
  expect(query).toContain("secondfire_document_levels");
  expect(query).toContain("replyQuotes");
});

it("lets a reply from an ordinary chat go", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { prisma } = database(false);

  await expect(protectedOutboundSource(prisma, "fixture-message")).resolves.toBe(false);
});
