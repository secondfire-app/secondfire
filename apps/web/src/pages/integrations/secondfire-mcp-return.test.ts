import { expect, it, vi } from "vitest";
import { desktopMcpReturn, mobileMcpReturn } from "./secondfire-mcp-return";

it("returns the provider response to a protocol accepted by both 0.40.0 and new desktop packages", async () => {
  const builders = import.meta.glob<{ default: { protocols: { schemes: string[] }[] } }>(
    "../../../../*/electron-builder.mjs",
  );
  expect(Object.keys(builders)).toHaveLength(1);
  const { default: config } = await Object.values(builders)[0]!();
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  try {
    const params = new URLSearchParams("state=desktop-session&code=a%2Bb&scheme=other");
    const returned = desktopMcpReturn(params);
    expect(returned).toBe(`koala-team://mcp-oauth?${params}`);
    const scheme = new URL(returned!).protocol.slice(0, -1);
    expect(config.protocols[0]!.schemes).toContain(scheme);
    expect(desktopMcpReturn(new URLSearchParams("state=mobile-session"))).toBeNull();
    expect(mobileMcpReturn(params)).toBeNull();
    const mobile = new URLSearchParams("state=mobile-session&code=a%2Bb&scheme=other");
    expect(mobileMcpReturn(mobile)).toBe(`secondfire://mcp-oauth?${mobile}`);
    expect(desktopMcpReturn(new URLSearchParams("state=browser-session"))).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
