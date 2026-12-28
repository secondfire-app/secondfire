import {
  SIGN_IN_ADDRESS_ERROR,
  SIGN_IN_OTHER_ACCOUNT_ERROR,
  SIGN_IN_PLAN_REFUSED_ERROR,
} from "@secondfire/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { terminalOAuthRefreshErrorMarker } from "../../../runtime/pi/models/model-auth-resolution.js";
import { answering, FakeChatGpt, HOST_ID } from "./fake-service.test-support.js";
import { MODEL_SIGN_IN_HOST_ID_ENV } from "./provider-id.js";
import type { ChatGptPlanCredential, KnownChatGptSignIn } from "./sign-in.js";
import {
  createChatGptPlanLogin,
  refreshChatGptPlanCredential,
  revokeChatGptPlanCredential,
} from "./sign-in.js";

const TOKEN = "/api/accounts/oauth/token";
const REVOKE = "/oauth/revoke";
const KEYS = "/.well-known/jwks.json";
const signal = new AbortController().signal;
let service: FakeChatGpt;

beforeEach(async () => {
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, HOST_ID);
  service = await FakeChatGpt.create();
});
afterEach(() => vi.unstubAllEnvs());

type Finish = (link: string) => string;
const approve: Finish = (link) => service.approve(link);

function signIn(finish: Finish = approve, known?: KnownChatGptSignIn) {
  return createChatGptPlanLogin({ fetch: service.fetch, known })(answering(finish));
}

const refresh = (credential: ChatGptPlanCredential) =>
  refreshChatGptPlanCredential(credential, signal, { fetch: service.fetch });

describe("signing in", () => {
  it("saves the account, its registration and what it allowed", async () => {
    const credential = await signIn();
    expect(credential).toMatchObject({
      accountId: "user-fake-1",
      clientId: service.grants[0]?.clientId,
      refresh: service.grants[0]?.refresh,
      email: "person@example.com",
    });
    expect(credential.scopes).toContain("chatgpt.tokens.use.direct");
    expect(credential.expires).toBeGreaterThan(Date.now() + 3_500_000);
  });

  it("does not start without a valid host id", async () => {
    vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, "my-server");
    await expect(signIn()).rejects.toThrow("host id");
  });

  it.each([
    ["only the code", (address: string) => new URL(address).searchParams.get("code") ?? ""],
    ["an address cut before the registration", (address: string) => address.split("&client_id")[0]],
  ])("asks for the full address after %s", async (_name, cut) => {
    // The registration comes last here, so a shortened copy loses it.
    const reordered: Finish = (link) => {
      const url = new URL(service.approve(link));
      const clientId = url.searchParams.get("client_id") ?? "";
      url.searchParams.delete("client_id");
      url.searchParams.append("client_id", clientId);
      return cut(url.toString()) ?? "";
    };
    await expect(signIn(reordered)).rejects.toThrow(SIGN_IN_ADDRESS_ERROR);
    expect(service.to(TOKEN)).toHaveLength(0);
  });

  it("refuses an address from another attempt", async () => {
    const other: Finish = (link) => {
      const url = new URL(service.approve(link));
      url.searchParams.set("state", "someone-else");
      return url.toString();
    };
    await expect(signIn(other)).rejects.toThrow("state mismatch");
    expect(service.to(TOKEN)).toHaveLength(0);
  });

  it("stops when the person declines", async () => {
    await expect(signIn((link) => service.decline(link))).rejects.toThrow("access_denied");
    expect(service.to(TOKEN)).toHaveLength(0);
  });

  it.each([
    ["signed by another key", { forged: true as const }],
    ["from another issuer", { issuer: "https://auth.example.com" }],
    ["meant for another app", { audience: "app_other" }],
    ["expired", { expiresAt: Math.floor(Date.now() / 1000) - 60 }],
    ["from another attempt", { nonce: "other" }],
  ])("refuses an identity %s and ends its access", async (_name, change) => {
    service.idToken = change;
    await expect(signIn()).rejects.toThrow();
    expect(service.grants[0]?.dead).toBe("refresh_token_invalidated");
  });

  it("refuses a sign-in that did not allow plan use", async () => {
    service.scope = "openid profile email offline_access";
    await expect(signIn()).rejects.toThrow(SIGN_IN_PLAN_REFUSED_ERROR);
    expect(service.grants[0]?.dead).toBe("refresh_token_invalidated");
  });

  it("survives a passing failure of the key list, since the code is already spent", async () => {
    service.outage(KEYS, () => new Response(null, { status: 503 }));
    await expect(signIn()).resolves.toMatchObject({ accountId: "user-fake-1" });
  });
});

describe("signing in again", () => {
  const compact = ({ searchParams }: URL) =>
    `${searchParams.get("code")}#${searchParams.get("state")}`;
  /** What each app sends when OpenAI leaves out the registration it already knows. */
  const withoutRegistration: [string, (address: URL) => string][] = [
    ["the desktop app", compact],
    ["the web app, where the address is pasted", (address) => address.toString()],
    ["the phone, where the copy brings a line break", (address) => `${address}\n`],
  ];
  const omitting =
    (send: (address: URL) => string): Finish =>
    (link) => {
      const url = new URL(service.approve(link));
      url.searchParams.delete("client_id");
      return send(url);
    };

  it.each(withoutRegistration)("reuses the registration from %s", async (_name, send) => {
    const first = await signIn();
    const again = await signIn(omitting(send), first);
    expect(again.clientId).toBe(first.clientId);
    expect(again.refresh).not.toBe(first.refresh);
  });

  it.each(withoutRegistration)(
    "still needs the attempt's own state from %s",
    async (_name, send) => {
      const first = await signIn();
      const other = omitting((address) => {
        address.searchParams.set("state", "someone-else");
        return send(address);
      });
      await expect(signIn(other, first)).rejects.toThrow("state mismatch");
      expect(service.to(TOKEN)).toHaveLength(1);
    },
  );

  it("asks for the full address when a first sign-in has no registration to fall back on", async () => {
    await expect(signIn(omitting(compact))).rejects.toThrow(SIGN_IN_ADDRESS_ERROR);
    expect(service.to(TOKEN)).toHaveLength(0);
  });

  it("refuses an address that names the registration twice", async () => {
    const first = await signIn();
    const doubled: Finish = (link) => `${service.approve(link)}&client_id=app_other`;
    await expect(signIn(doubled, first)).rejects.toThrow(SIGN_IN_ADDRESS_ERROR);
    expect(service.to(TOKEN)).toHaveLength(1);
  });

  it("does not move the connection to another account", async () => {
    const first = await signIn();
    const other = { sub: "user-fake-2", email: "other@example.com" };
    await expect(signIn((link) => service.approve(link, other), first)).rejects.toThrow(
      SIGN_IN_OTHER_ACCOUNT_ERROR,
    );
  });
});

describe("refreshing", () => {
  it("rotates the refresh token and keeps the rest", async () => {
    const first = await signIn();
    const next = await refresh(first);
    expect(next).toMatchObject({
      accountId: first.accountId,
      clientId: first.clientId,
      scopes: first.scopes,
      email: first.email,
      refresh: service.grants[0]?.refresh,
    });
    expect(next.access).not.toBe(first.access);
  });

  it.each([
    "invalid_grant",
    "invalid_refresh_token",
    "token_expired",
    "refresh_token_expired",
    "refresh_token_invalidated",
    "refresh_token_reused",
  ])("asks to sign in again after %s", async (code) => {
    const credential = await signIn();
    const grant = service.grants[0];
    if (grant) grant.dead = code;
    const error = await refresh(credential).catch((caught: unknown) => caught);
    expect(terminalOAuthRefreshErrorMarker(error)).toBe("invalid_grant");
  });

  it.each([
    ["a configuration problem", 401, { error: "invalid_client" }],
    ["an outage", 503, { error: "invalid_grant" }],
  ])("keeps the sign-in through %s", async (_name, status, body) => {
    const credential = await signIn();
    service.outage(TOKEN, () => new Response(JSON.stringify(body), { status }));
    const error = await refresh(credential).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(terminalOAuthRefreshErrorMarker(error)).toBeUndefined();
  });

  it("never repeats the service's own words, which can quote a token", async () => {
    const credential = await signIn();
    service.outage(
      TOKEN,
      () => new Response(JSON.stringify({ error: `bad ${credential.refresh}` }), { status: 400 }),
    );
    const error = await refresh(credential).catch((caught: unknown) => caught);
    expect(String(error)).toContain("(400)");
    expect(String(error)).not.toContain(credential.refresh);
  });

  it("ends a sign-in that lost its permission", async () => {
    const credential = await signIn();
    const grant = service.grants[0];
    if (grant) grant.scope = "openid";
    const error = await refresh(credential).catch((caught: unknown) => caught);
    expect(terminalOAuthRefreshErrorMarker(error)).toBe("invalid_grant");
  });
});

describe("disconnecting", () => {
  it("ends the sign-in at OpenAI, trying again after a passing failure", async () => {
    const credential = await signIn();
    service.outage(REVOKE, () => new Response(null, { status: 503 }));
    await expect(revokeChatGptPlanCredential(credential, { fetch: service.fetch })).resolves.toBe(
      true,
    );
    expect(service.to(REVOKE)).toHaveLength(2);
    expect(service.grants[0]?.dead).toBeDefined();
  });

  it("says so when OpenAI never confirms", async () => {
    const credential = await signIn();
    const down = () => new Response(null, { status: 503 });
    service.outage(REVOKE, down, down, down, down);
    await expect(revokeChatGptPlanCredential(credential, { fetch: service.fetch })).resolves.toBe(
      false,
    );
  });

  it("sends the token only to OpenAI's own address", async () => {
    const credential = await signIn();
    service.outage(
      "/.well-known/openid-configuration",
      () =>
        new Response(
          JSON.stringify({
            issuer: "https://auth.openai.com",
            revocation_endpoint: "https://auth.example.com/oauth/revoke",
          }),
        ),
    );
    await expect(revokeChatGptPlanCredential(credential, { fetch: service.fetch })).resolves.toBe(
      false,
    );
    expect(service.to(REVOKE)).toHaveLength(0);
  });
});
