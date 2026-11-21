import type { Credential, OAuthCredential } from "@earendil-works/pi-ai";
import { deferred } from "@rakazo/core/test-async";
import type { Logger, TestSink } from "@rakazo/logging";
import { createLogger, createTestSink, getLogger, installLogger } from "@rakazo/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHATGPT_OAUTH_PROVIDER, PiOAuthLogins } from "./pi-oauth.js";

const actor = { userId: "fake-member", spaceId: "fake-space" };
const credential: OAuthCredential = {
  type: "oauth",
  access: "fake-access-secret",
  refresh: "fake-refresh-secret",
  expires: 9_999_999_999_999,
};

describe("model sign-in lifecycle logs", () => {
  let sink: TestSink;
  let previousLogger: Logger;
  const sessions: PiOAuthLogins<string>[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    previousLogger = getLogger();
    sink = createTestSink();
    installLogger(createLogger({ service: "test", sinks: [sink] }));
  });

  afterEach(async () => {
    await Promise.all(sessions.splice(0).map((session) => session.abortAll()));
    installLogger(previousLogger);
    vi.useRealTimers();
  });

  function deviceSignIn(expiresInSeconds = 60) {
    const exchange = deferred<Credential>();
    const stopped = vi.fn();
    const logins = new PiOAuthLogins<string>(async (_provider, _type, interaction) => {
      interaction.signal?.addEventListener("abort", stopped);
      interaction.notify({
        type: "device_code",
        userCode: "fake-device-secret",
        verificationUri: "https://auth.example.test/?code=fake-url-secret",
        expiresInSeconds,
      });
      return exchange.promise;
    });
    sessions.push(logins);
    return { logins, exchange, stopped };
  }

  const begin = (logins: PiOAuthLogins<string>) =>
    logins.begin({
      ...actor,
      provider: CHATGPT_OAUTH_PROVIDER,
      label: "fake-private-label",
      measure: { attempt: 3, surface: "android" },
      persist: async () => "fake-saved-connection",
    });

  function lifecycle() {
    return sink.events.filter((event) => event.message === "model sign-in lifecycle");
  }

  it("saves an authorized connection without adding subscription lifecycle logs", async () => {
    const { logins, exchange } = deviceSignIn();
    const started = await begin(logins);
    exchange.resolve(credential);
    await vi.waitFor(async () =>
      expect(await logins.complete(started.loginId, actor)).toMatchObject({ status: "connected" }),
    );
    expect(lifecycle()).toEqual([]);
    const serialized = JSON.stringify(sink.events);
    for (const privateValue of [
      ...Object.values(actor),
      credential.access,
      credential.refresh,
      "fake-device-secret",
      "fake-url-secret",
      "fake-private-label",
      "fake-saved-connection",
      "auth.example.test",
    ]) {
      expect(serialized).not.toContain(privateValue);
    }
  });

  it("expires a sign-in without adding lifecycle logs or requiring status reads", async () => {
    const { logins, stopped } = deviceSignIn(1);
    const started = await begin(logins);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stopped).toHaveBeenCalledOnce();
    expect(lifecycle()).toEqual([]);
    await logins.cancel(started.loginId, actor);
    expect(stopped).toHaveBeenCalledOnce();
    expect(lifecycle()).toEqual([]);
  });

  it("classifies a local start deadline as a timeout", async () => {
    const exchange = deferred<Credential>();
    const logins = new PiOAuthLogins<string>(() => exchange.promise);
    sessions.push(logins);
    const result = expect(begin(logins)).rejects.toThrow("Subscription sign-in did not start");
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
    expect(lifecycle()).toEqual([]);
  });

  it("interrupts an in-memory sign-in on shutdown without new lifecycle logs", async () => {
    const { logins, stopped } = deviceSignIn();
    await begin(logins);
    await logins.abortAll();
    expect(stopped).toHaveBeenCalledOnce();
    expect(lifecycle()).toEqual([]);
  });

  it("stops both a replacement and an explicit cancellation without lifecycle logs", async () => {
    const { logins, stopped } = deviceSignIn();
    const first = await begin(logins);
    const second = await begin(logins);
    await logins.cancel(second.loginId, actor);
    expect(second.loginId).not.toBe(first.loginId);
    expect(stopped).toHaveBeenCalledTimes(2);
    expect(lifecycle()).toEqual([]);
  });

  it("returns a provider refusal without copying its response into lifecycle logs", async () => {
    const { logins, exchange } = deviceSignIn();
    const started = await begin(logins);
    exchange.reject(new Error("access_denied: fake-private-response"));
    await vi.waitFor(async () =>
      expect(await logins.complete(started.loginId, actor)).toMatchObject({ status: "error" }),
    );
    expect(lifecycle()).toEqual([]);
    expect(JSON.stringify(sink.events)).not.toContain("fake-private-response");
  });

  it("exchanges a pasted code without introducing lifecycle logs", async () => {
    const codeReceived = deferred<string>();
    const logins = new PiOAuthLogins<string>(async (_provider, _type, interaction) => {
      interaction.notify({
        type: "auth_url",
        url: "https://auth.example.test/",
        instructions: "open",
      });
      const code = await interaction.prompt({ type: "manual_code", message: "Paste code" });
      codeReceived.resolve(code);
      return credential;
    });
    sessions.push(logins);
    const started = await begin(logins);
    await logins.submit(started.loginId, actor, "fake-pasted-secret", async () => "saved");
    expect(await codeReceived.promise).toBe("fake-pasted-secret");
    await vi.waitFor(async () =>
      expect(await logins.complete(started.loginId, actor)).toMatchObject({ status: "connected" }),
    );
    expect(lifecycle()).toEqual([]);
    expect(JSON.stringify(sink.events)).not.toContain("fake-pasted-secret");
  });
});
