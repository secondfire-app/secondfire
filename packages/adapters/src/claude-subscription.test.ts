import { afterEach, expect, it, vi } from "vitest";
import { protocolFixtureGateway } from "./koala-protocol.test-support.js";
import { modelCredentialDto } from "./models/model-connect.js";
import { serializeModelSecret } from "./models/model-secret.js";
import { PiRuntimeCredentialStore } from "./runtime/pi/models/pi-credentials.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";
import { PiOAuthLogins, resolveModelAuth } from "./runtime/pi/models/pi-oauth.js";
import { PiAgentRuntime } from "./runtime/pi/pi-runtime.js";

afterEach(() => vi.unstubAllGlobals());

const credential = {
  type: "oauth" as const,
  access: "sk-ant-oat-invented-test-only",
  refresh: "invented-refresh",
  expires: Date.now() + 3_600_000,
};

it("offers Claude sign-in and starts a browser flow without a local callback server", async () => {
  const models = listPiCatalog().filter((model) => model.provider === "anthropic");
  expect(models.length).toBeGreaterThan(0);
  expect(models.every((model) => model.signIn === "auth-url")).toBe(true);
  const logins = new PiOAuthLogins();
  const actor = { userId: "matteo-test", spaceId: "space-test" };
  const login = await logins.begin({
    ...actor,
    provider: "anthropic",
    codePage: true,
    persist: async () => ({}),
  });
  try {
    expect(login.mode).toBe("auth-url");
    const url = new URL(login.verificationUri);
    expect(url.origin).toBe("https://claude.ai");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://platform.claude.com/oauth/code/callback",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  } finally {
    await logins.cancel(login.loginId, actor);
  }
});

it("resolves a personal Claude subscription and never exposes its token in the connection DTO", async () => {
  const plaintext = serializeModelSecret({ kind: "oauth", credential });
  const resolved = await resolveModelAuth(plaintext, "anthropic");
  expect(resolved.apiKey).toBe(credential.access);
  const dto = modelCredentialDto(
    { id: "claude-test", provider: "anthropic", label: "Claude" },
    plaintext,
  );
  expect(dto.authKind).toBe("oauth");
  expect(dto.reconnectRequired).not.toBe(true);
  expect(JSON.stringify(dto)).not.toContain(credential.access);
  const store = new PiRuntimeCredentialStore("anthropic", credential);
  expect(await store.read("anthropic")).toEqual(credential);
  expect(await store.read("openai-codex")).toBeUndefined();
});

it("runs a Claude subscription turn through the real runtime without exposing credentials", async () => {
  const requests: { url: string; authorization: string | null }[] = [];
  const events = [
    {
      type: "message_start",
      message: {
        id: "fixture",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 0 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Ciao Matteo" } },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 3 },
    },
    { type: "message_stop" },
  ];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push({ url: request.url, authorization: request.headers.get("authorization") });
    return new Response(
      events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
      {
        headers: { "content-type": "text/event-stream" },
      },
    );
  });
  const output = [];
  for await (const event of new PiAgentRuntime({ gateway: protocolFixtureGateway }).run(
    {
      botId: "test-bot",
      threadId: "test-thread",
      runId: "test-claude-subscription",
      prompt: "Saluta Matteo",
      instructions: "Rispondi in italiano.",
      history: [],
      tools: [],
      model: { provider: "anthropic", id: "claude-haiku-5-5", oauth: { credential } },
    },
    { signal: AbortSignal.timeout(5_000) },
  ))
    output.push(event);
  expect(output).toContainEqual(expect.objectContaining({ type: "done", text: "Ciao Matteo" }));
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]!.url).origin).toBe("https://api.anthropic.com");
  expect(requests[0]!.authorization).toBe(`Bearer ${credential.access}`);
  expect(JSON.stringify(output)).not.toContain(credential.access);
  expect(JSON.stringify(output)).not.toContain(credential.refresh);
});
