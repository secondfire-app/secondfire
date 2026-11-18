import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runRuntimeEnvFromProcess } from "./runs/assembly/run-runtime.js";
import { normalizeMemoryEndpoint, spaceMemoryFromEnv } from "./space-memory-config.js";

const base = { NODE_ENV: "test" };
const valid = {
  KOALA_MEMORY_SPACE_ID: "space-a",
  KOALA_SPACE_MEMORY_MCP_URL: " http://LOCALHOST:80/mcp ",
};
describe("installation space memory configuration", () => {
  it.each([
    {},
    { KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG" },
    { KOALA_MEMORY_SPACE_ID: "space-a", KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG" },
    {
      KOALA_SPACE_MEMORY_MCP_URL: valid.KOALA_SPACE_MEMORY_MCP_URL,
      KOALA_SPACE_MEMORY_MCP_SLUG: "INVALID SLUG",
    },
    { KOALA_MEMORY_SPACE_ID: "space-a" },
    { KOALA_SPACE_MEMORY_MCP_URL: valid.KOALA_SPACE_MEMORY_MCP_URL },
    { ...valid, KOALA_SPACE_MEMORY_MCP_URL: " " },
  ])("does not change worker settings when incomplete (%#)", (source) => {
    expect(spaceMemoryFromEnv(source)).toBeUndefined();
    expect(runRuntimeEnvFromProcess({ ...base, ...source })).toEqual(
      runRuntimeEnvFromProcess(base),
    );
  });
  it("normalizes the URL and defaults the slug in the worker", () => {
    expect(runRuntimeEnvFromProcess({ ...base, ...valid }).spaceMemory).toEqual({
      spaceId: "space-a",
      url: "http://localhost/mcp",
      slug: "memoria-koala",
    });
    expect(spaceMemoryFromEnv({ ...valid, KOALA_SPACE_MEMORY_MCP_SLUG: "archivio" })?.slug).toBe(
      "archivio",
    );
  });
  it.each([
    "http://alice:secret@localhost/mcp",
    "http://localhost/mcp?api_key=secret",
    "http://localhost/mcp#secret",
  ])("refuses URL credentials without echoing them (%#)", (url) => {
    for (const parse of [spaceMemoryFromEnv, runRuntimeEnvFromProcess]) {
      expect(() => parse({ ...base, ...valid, KOALA_SPACE_MEMORY_MCP_URL: url })).toThrow(
        /KOALA_SPACE_MEMORY_MCP_URL/,
      );
      try {
        parse({ ...base, ...valid, KOALA_SPACE_MEMORY_MCP_URL: url });
      } catch (error) {
        expect(String(error)).not.toContain("secret");
      }
    }
  });
  it.each([
    "ftp://localhost/mcp",
    "not a url",
    "http://169.254.169.254/latest",
    "http://metadata.google.internal/",
    "http://[fd00:ec2::254]/",
  ])("refuses invalid and metadata endpoints (%s)", (url) => {
    expect(() => spaceMemoryFromEnv({ ...valid, KOALA_SPACE_MEMORY_MCP_URL: url })).toThrow(
      "KOALA_SPACE_MEMORY_MCP_URL",
    );
  });
  it.each(["bad__slug", "Mixed Case", "x/y", "a".repeat(65)])(
    "refuses ambiguous slugs (%#)",
    (slug) => {
      expect(() => spaceMemoryFromEnv({ ...valid, KOALA_SPACE_MEMORY_MCP_SLUG: slug })).toThrow(
        "KOALA_SPACE_MEMORY_MCP_SLUG",
      );
    },
  );
});

it("documents the installation keys and the Docker loopback boundary", () => {
  const example = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8");
  for (const key of ["KOALA_SPACE_MEMORY_MCP_URL", "KOALA_SPACE_MEMORY_MCP_SLUG"])
    expect(new RegExp(`^${key}=`, "m").test(example), key).toBe(true);
  const docs = readFileSync(
    new URL("../../../docs/self-host-integrations.md", import.meta.url),
    "utf8",
  );
  expect(docs).toContain("KOALA_SPACE_MEMORY_MCP_URL");
  expect(docs).toContain("KOALA_SPACE_MEMORY_MCP_SLUG");
  expect(docs).toMatch(/Docker[^\n]*127\.0\.0\.1[^\n]*contenitore/);
});

it.each(["[::1]", "localhost."])(
  "compares %s as loopback without changing the configured endpoint",
  (host) => {
    const url = `http://${host}:18763/mcp/`;
    const config = spaceMemoryFromEnv({ ...valid, KOALA_SPACE_MEMORY_MCP_URL: url });
    expect(config?.url).toBe(url);
    expect(normalizeMemoryEndpoint(url)).toBe("http://127.0.0.1:18763/mcp");
  },
);
