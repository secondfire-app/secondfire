import { createHash } from "node:crypto";
import { openAesGcm } from "@secondfire/core/node/aes-gcm";
import { expect, it } from "vitest";
import { openScreenCapability, sealScreenCapability } from "./screen-capability.js";

const scope = {
  botId: "bot",
  computerId: "computer",
  botGeneration: 2,
  computerGeneration: 3,
  controlLeaseId: null,
};

it("gives a link to Pilot's screen that a server from before it had one cannot open", () => {
  const pilot = { viewer: "person", browser: "own", session: "session 1", link: "once" };
  const sealed = (more: object) =>
    new URL(
      sealScreenCapability(
        "http://127.0.0.1:49152/embed.html",
        "secret",
        "https://app.example",
        { ...scope, ...more },
        100,
      ),
    ).pathname;
  /** How every server before opens a link: whatever else is sealed in it goes unread. */
  const earlier = (path: string) => {
    const [, policy, expiresAt, token] = /session\/(\w+)\/(\d+)\.([\w-]+)/.exec(path)!;
    const key = createHash("sha256").update("secret").digest();
    return openAesGcm(Buffer.from(token!, "base64url"), key, Buffer.from(`${policy}:${expiresAt}`));
  };
  expect(earlier(sealed({}))).not.toBeNull();
  expect(earlier(sealed({ pilot }))).toBeNull();
  expect(openScreenCapability(sealed({ pilot }), "secret", 101)?.scope).toEqual({
    ...scope,
    pilot,
  });
});
