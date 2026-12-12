import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import { searchRunTools } from "./run-tool-search.js";

describe("searchRunTools with Koala data levels", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("skips public MCP directory search when the run has restricted data", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const searchPublicMcpCatalog = vi.fn(async () => []);
    const ctx = {
      runId: "run-1",
      run: { id: "run-1", spaceId: "space-1", userId: "user-1", trigger: "user" },
      thread: { id: "thread-1", groupId: null },
      context: { signal: new AbortController().signal },
      tools: { offered: [{ name: "add_mcp_server" }] },
      providers: {},
      deps: {
        prisma: {
          message: { findMany: async () => [] },
          $queryRaw: async () => [{ level: "riservato" }],
        },
        searchPublicMcpCatalog,
      },
    } as unknown as RunContext;

    const result = await searchRunTools(ctx, { query: "confidential invoice", limit: 5 });

    expect(result).toEqual({ hits: [] });
    expect(searchPublicMcpCatalog).not.toHaveBeenCalled();
  });
});
