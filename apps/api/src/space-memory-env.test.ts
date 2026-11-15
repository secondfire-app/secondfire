import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = { NODE_ENV: "test", DATABASE_URL: "postgres://fake:fake@localhost:15432/fake" };
describe("API space memory startup", () => {
  it.each([
    {},
    { KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG" },
    { KOALA_MEMORY_SPACE_ID: "space-a", KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG" },
    {
      KOALA_SPACE_MEMORY_MCP_URL: "http://127.0.0.1:18763/mcp",
      KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG",
    },
    { KOALA_MEMORY_SPACE_ID: "space-a" },
    { KOALA_SPACE_MEMORY_MCP_URL: "http://127.0.0.1:18763/mcp" },
  ])("is unchanged when disabled (%#)", (source) => {
    expect(loadEnv({ ...base, ...source })).toEqual(loadEnv(base));
  });
  it("loads the operator endpoint with a default slug", () => {
    expect(
      loadEnv({
        ...base,
        KOALA_MEMORY_SPACE_ID: "space-a",
        KOALA_SPACE_MEMORY_MCP_URL: "http://127.0.0.1:18763/mcp",
      }).spaceMemory,
    ).toEqual({ spaceId: "space-a", url: "http://127.0.0.1:18763/mcp", slug: "memoria-koala" });
  });
  it.each(["http://user:password@localhost/mcp", "http://localhost/mcp?token=password"])(
    "refuses credentials at startup (%#)",
    (url) => {
      expect(() =>
        loadEnv({ ...base, KOALA_MEMORY_SPACE_ID: "space-a", KOALA_SPACE_MEMORY_MCP_URL: url }),
      ).toThrow("KOALA_SPACE_MEMORY_MCP_URL");
    },
  );
});
