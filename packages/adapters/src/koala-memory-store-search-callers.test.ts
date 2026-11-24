import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Koala fork, attività riservata (24/11/2026). `MarkdownMemoryStore.search` filters by the origin
 * of a document, not by who may see its agent: asked without `botId` from a worker's system
 * context it also returns the notes of an agent the person has hidden. No product path calls it
 * today. This guard keeps it so: a new caller must pass the run's own `botId`, and be added here.
 */
describe("Koala memory store search", () => {
  it("is called by no product path without the agent of the run", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const calls: Record<string, string[]> = {};
    for (const file of globSync("{packages,apps}/*/src/**/*.{ts,tsx}", { cwd: root })) {
      if (/\.(test|spec|test-support)\./.test(file)) continue;
      const code = readFileSync(join(root, file), "utf8");
      // The store reaches code under a name with «memory» in it: `memory`, `deps.memory`, `memoryStore`.
      for (const match of code.matchAll(/\b\w*[mM]emory\w*\s*\??\.\s*search\s*\(/g)) {
        const call = code.slice(match.index, match.index + 400);
        calls[file] = [...(calls[file] ?? []), /\bbotId\b/.test(call) ? "botId" : "no botId"];
      }
    }
    expect(calls).toEqual({});
  });
});
