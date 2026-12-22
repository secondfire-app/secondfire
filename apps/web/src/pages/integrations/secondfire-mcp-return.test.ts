import { expect, it, vi } from "vitest";
import { desktopMcpReturn } from "./secondfire-mcp-return";

it("returns the provider response to the protocol registered by the desktop package", async () => {
  const builder = "../../../../koala-pilot/electron-builder.mjs";
  const { default: config } = await import(builder);
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  try {
    const params = new URLSearchParams("state=desktop-session&code=a%2Bb&scheme=other");
    expect(desktopMcpReturn(params)).toBe(
      `${config.protocols[0].schemes[0]}://mcp-oauth?${params}`,
    );
    expect(desktopMcpReturn(new URLSearchParams("state=mobile-session"))).toBeNull();
    expect(desktopMcpReturn(new URLSearchParams("state=browser-session"))).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
