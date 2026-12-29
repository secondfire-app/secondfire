import { afterEach, expect, it, vi } from "vitest";
import { FakeChatGpt, HOST_ID } from "./fake-service.test-support.js";
import { MODEL_SIGN_IN_HOST_ID_ENV, OPENAI_CHATGPT_PROVIDER_ID } from "./provider-id.js";
import type { ChatGptPlanCredential } from "./sign-in.js";

const actor = { userId: "user", spaceId: "space" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function catalogProviders() {
  const { listPiCatalog } = await import("../../../runtime/pi/models/pi-models.js");
  return new Set(listPiCatalog().map((entry) => entry.provider));
}

it("stays off without a valid host id", async () => {
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, "");
  const { modelProviderAllowed } = await import("../../../models/model-provider-allowlist.js");
  const allowed = () => modelProviderAllowed(null, OPENAI_CHATGPT_PROVIDER_ID);
  expect(allowed()).toBe(false);
  expect(modelProviderAllowed(new Set([OPENAI_CHATGPT_PROVIDER_ID]), "openai-chatgpt")).toBe(false);
  const providers = await catalogProviders();
  expect(providers).not.toContain(OPENAI_CHATGPT_PROVIDER_ID);
  expect(providers).toContain("openai-codex");
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, "not-a-host-id");
  expect(allowed()).toBe(false);
});

it("sits beside the current ChatGPT sign-in once a host id is set", async () => {
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, `urn:uuid:${HOST_ID.toUpperCase()}`);
  const providers = await catalogProviders();
  expect(providers).toContain(OPENAI_CHATGPT_PROVIDER_ID);
  expect(providers).toContain("openai-codex");
  const { modelProviderAllowed } = await import("../../../models/model-provider-allowlist.js");
  expect(modelProviderAllowed(new Set(["local"]), OPENAI_CHATGPT_PROVIDER_ID)).toBe(false);
});

it("is never paid for by the installation", async () => {
  const { refuseInstallationFunding } = await import(
    "../../../runs/turn/secondfire-subscription-model.js"
  );
  expect(() => refuseInstallationFunding(OPENAI_CHATGPT_PROVIDER_ID, "gpt-6.2-sol")).toThrow(
    "Connect that model provider again.",
  );
  expect(() => refuseInstallationFunding("openai", "gpt-6-luna")).not.toThrow();
});

/** Runs the person's sign-in through the shared sign-in sessions, as the API does. */
async function signInSession(service: FakeChatGpt) {
  const { PiOAuthLogins } = await import("../../../runtime/pi/models/pi-oauth.js");
  const logins = new PiOAuthLogins<ChatGptPlanCredential>();
  const persist = async ({ credential }: { credential: unknown }) =>
    credential as ChatGptPlanCredential;
  const started = await logins.begin({
    ...actor,
    provider: OPENAI_CHATGPT_PROVIDER_ID,
    persist,
  });
  return {
    async finish(address: (link: string) => string) {
      await logins.submit(started.loginId, actor, address(started.verificationUri), persist);
      return vi.waitFor(async () => {
        const result = await logins.finish(started.loginId, actor);
        if (result.status === "pending") throw new Error("pending");
        return result;
      });
    },
    service,
  };
}

async function turnedOn() {
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, HOST_ID);
  vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "true");
  const service = await FakeChatGpt.create();
  vi.stubGlobal("fetch", service.fetch);
  return service;
}

it("offers exactly the models the signed-in account lists", async () => {
  const service = await turnedOn();
  const signIn = await signInSession(service);
  const result = await signIn.finish((link) => service.approve(link));
  if (result.status !== "connected") throw new Error("not connected");
  const catalogs = await import("../../../runtime/pi/models/pi-codex-catalog.js");
  const secret = { kind: "oauth" as const, credential: result.value };
  const catalog = new catalogs.CodexCatalogCache({ enabled: true });
  const listed = (id: string) =>
    catalogs.codexLiveListsModel(catalog, actor.userId, secret, id, { waitMs: 5_000 });
  expect(await listed("gpt-6.2-sol")).toBe(true);
  expect(await listed("gpt-6-astra")).toBe(false);
  await expect(
    catalogs.resolveCodexOAuthDefaultModel(catalog, actor.userId, secret, "gpt-6-astra", {
      modelPicked: true,
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    catalogs.resolveCodexOAuthDefaultModel(catalog, actor.userId, secret, undefined),
  ).resolves.toBe("gpt-6.2-sol");

  const { listPiCatalog } = await import("../../../runtime/pi/models/pi-models.js");
  const merged = catalogs.applyCodexLiveCatalog(
    listPiCatalog(),
    {
      byProvider: { [OPENAI_CHATGPT_PROVIDER_ID]: "oauth", "openai-codex": "oauth" },
      byModel: {},
      secretIdByProvider: { [OPENAI_CHATGPT_PROVIDER_ID]: "new", "openai-codex": "current" },
    },
    new Map([["new", [{ slug: "gpt-6.2-sol", reasoningEfforts: [], supportsFastTier: false }]]]),
  );
  const idsOf = (provider: string) =>
    merged.filter((entry) => entry.provider === provider).map((entry) => entry.id);
  expect(idsOf(OPENAI_CHATGPT_PROVIDER_ID)).toEqual(["gpt-6.2-sol"]);
  // The current sign-in keeps its own list.
  expect(idsOf("openai-codex").length).toBeGreaterThan(1);
});

it("tells the person what to paste", async () => {
  const service = await turnedOn();
  const signIn = await signInSession(service);
  const result = await signIn.finish(
    (link) => new URL(service.approve(link)).searchParams.get("code") ?? "",
  );
  expect(result).toMatchObject({
    status: "error",
    error: "Copy the full address of the page that did not open, then start again.",
  });
});
