import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { VOICE_LIVE_WS_PATH } from "@secondfire/contracts/voice-live";
import { afterEach, expect, it, vi } from "vitest";
import { LiveVoiceBridge } from "./live-voice-bridge.js";

afterEach(() => vi.unstubAllEnvs());

/** The HTTP status the upgrade answers with, once authentication has had its turn. */
async function upgradeStatus(query: string) {
  const authenticate = vi.fn(async () => null);
  const bridge = new LiveVoiceBridge({
    trustedOrigin: () => true,
    authenticate,
  } as unknown as ConstructorParameters<typeof LiveVoiceBridge>[0]);
  const end = vi.fn();
  const socket = {
    destroyed: false,
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    destroy: vi.fn(),
    end,
  } as unknown as Duplex;
  const request = {
    url: `${VOICE_LIVE_WS_PATH}?${query}`,
    headers: { host: "app.test" },
  } as IncomingMessage;
  expect(bridge.handleUpgrade(request, socket, Buffer.alloc(0))).toBe(true);
  await vi.waitFor(() => expect(end).toHaveBeenCalled());
  return { status: String(end.mock.calls[0]?.[0]).split(" ")[1], authenticate };
}

it("refuses Live control without a bot chat while the pilot is on", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { status, authenticate } = await upgradeStatus("screen=1");

  expect(status).toBe("403");
  expect(authenticate).not.toHaveBeenCalled();
});

it.each([
  ["a bot chat", { KOALA_PILOT: "1" }, "screen=1&botId=bot-1"],
  [
    "an installation that allows it",
    { KOALA_PILOT: "1", KOALA_LIVE_WITHOUT_CHAT: "1" },
    "screen=1",
  ],
  ["the pilot off", { KOALA_PILOT: "0" }, "screen=1"],
])("lets Live control through to sign-in with %s", async (_label, env, query) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const { status, authenticate } = await upgradeStatus(query);

  expect(status).toBe("401");
  expect(authenticate).toHaveBeenCalled();
});
