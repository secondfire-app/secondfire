import { afterEach, expect, it, vi } from "vitest";
import { reservedChatFileError } from "./data-levels.js";

afterEach(() => vi.unstubAllEnvs());

function queryText(strings: readonly string[], values: readonly unknown[]): string {
  return strings
    .map((chunk, index) => chunk + (index < values.length ? flatten(values[index]) : ""))
    .join("");
}

function flatten(value: unknown): string {
  if (value && typeof value === "object" && "strings" in value && "values" in value) {
    const sql = value as { strings: readonly string[]; values: readonly unknown[] };
    return queryText(sql.strings, sql.values);
  }
  return "?";
}

it("refuses a chat file when the thread is Reserved by a document or a run artifact", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const query = vi.fn(async (_strings: TemplateStringsArray, ..._values: unknown[]) => [
    { hit: true },
  ]);
  await expect(
    reservedChatFileError({ $queryRaw: query } as never, "space-1", "art-1"),
  ).resolves.toBe("Un documento riservato resta nell’azienda.");
  const [strings, ...values] = query.mock.calls[0]!;
  const text = queryText(strings, values);
  expect(text).toContain("secondfire_document_levels");
  expect(text).toContain("replyQuotes");
  expect(text).toContain("secondfire_restricted_memory_threads");
  expect(text).toContain('"runId"');
});
