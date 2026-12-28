import type { IntegrationCatalogResult } from "@secondfire/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import { searchRunTools } from "./run-tool-search.js";

const catalogHit: IntegrationCatalogResult = {
  domain: "linear.app",
  name: "Linear",
  description: "Issue tracker",
  pageUrl: "https://linear.app",
  surfaces: [
    {
      kind: "mcp",
      slug: "linear",
      source: "https://mcp.linear.app/mcp",
      auth: { type: "oauth", headerName: null, note: null },
    },
  ],
};

function makeContext(options: {
  restricted: boolean;
  searchPublicMcpCatalog: ReturnType<
    typeof vi.fn<(query: string, signal: AbortSignal) => Promise<IntegrationCatalogResult[]>>
  >;
}): RunContext {
  return {
    runId: "run-1",
    run: { id: "run-1", spaceId: "space-1", userId: "user-1", trigger: "user" },
    thread: { id: "thread-1", groupId: null },
    context: { spaceId: "space-1", userId: "user-1", signal: new AbortController().signal },
    tools: { offered: [{ name: "add_mcp_server" }] },
    providers: {},
    state: { tainted: false, taintedBeyondOwnComputer: false, outsideText: "" },
    deps: {
      prisma: {
        message: { findMany: async () => [] },
        space: { findUniqueOrThrow: async () => ({ organization: { allowPersonalMcp: true } }) },
        spacePolicy: { findUnique: async () => null },
        $queryRaw: async () => (options.restricted ? [{ level: "riservato" }] : []),
        threadRun: { update: async () => ({}) },
      },
      searchPublicMcpCatalog: options.searchPublicMcpCatalog,
    },
  } as unknown as RunContext;
}

describe("searchRunTools with Koala data levels and catalog configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("skips public MCP directory search when the run has restricted data even with a catalog URL", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("INTEGRATIONS_CATALOG_URL", "https://catalog.example.test");
    const searchPublicMcpCatalog = vi.fn(async () => [catalogHit]);
    const ctx = makeContext({ restricted: true, searchPublicMcpCatalog });

    const result = await searchRunTools(ctx, { query: "confidential invoice", limit: 5 });

    expect(result).toEqual({ hits: [] });
    expect(searchPublicMcpCatalog).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "   ", "off", "OFF", "false", "none", "0", "no"])(
    "skips public MCP directory search in Koala pilot when INTEGRATIONS_CATALOG_URL is %s",
    async (value) => {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("INTEGRATIONS_CATALOG_URL", value ?? "");
      if (value === undefined) delete process.env.INTEGRATIONS_CATALOG_URL;
      const searchPublicMcpCatalog = vi.fn(async () => [catalogHit]);
      const ctx = makeContext({ restricted: false, searchPublicMcpCatalog });

      const result = await searchRunTools(ctx, { query: "linear", limit: 5 });

      expect(result).toEqual({ hits: [] });
      expect(searchPublicMcpCatalog).not.toHaveBeenCalled();
    },
  );

  it("searches the public MCP directory in Koala pilot when INTEGRATIONS_CATALOG_URL is set", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("INTEGRATIONS_CATALOG_URL", "https://catalog.example.test");
    const searchPublicMcpCatalog = vi.fn(async () => [catalogHit]);
    const ctx = makeContext({ restricted: false, searchPublicMcpCatalog });

    const result = await searchRunTools(ctx, { query: "linear", limit: 5 });

    expect(searchPublicMcpCatalog).toHaveBeenCalledOnce();
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]?.name).toBe("linear.app");
  });

  it("keeps public MCP directory search on by default outside Koala pilot, and turns it off on an explicit off value", async () => {
    vi.stubEnv("KOALA_PILOT", "");
    delete process.env.KOALA_PILOT;
    vi.stubEnv("INTEGRATIONS_CATALOG_URL", "");
    delete process.env.INTEGRATIONS_CATALOG_URL;
    const defaultSearch = vi.fn(async () => [catalogHit]);
    const defaultResult = await searchRunTools(
      makeContext({ restricted: false, searchPublicMcpCatalog: defaultSearch }),
      { query: "linear", limit: 5 },
    );
    expect(defaultSearch).toHaveBeenCalledOnce();
    expect(defaultResult.hits).toHaveLength(1);

    vi.stubEnv("INTEGRATIONS_CATALOG_URL", "off");
    const disabledSearch = vi.fn(async () => [catalogHit]);
    const disabledResult = await searchRunTools(
      makeContext({ restricted: false, searchPublicMcpCatalog: disabledSearch }),
      { query: "linear", limit: 5 },
    );
    expect(disabledSearch).not.toHaveBeenCalled();
    expect(disabledResult).toEqual({ hits: [] });
  });
});
