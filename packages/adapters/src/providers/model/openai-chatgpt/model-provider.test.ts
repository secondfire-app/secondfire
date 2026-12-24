import type { AssistantMessage, Context } from "@earendil-works/pi-ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { piBuiltinModels } from "../../../runtime/pi/models/pi-builtin-models.js";
import { PiRuntimeCredentialStore } from "../../../runtime/pi/models/pi-credentials.js";
import { answering, FakeChatGpt, HOST_ID } from "./fake-service.test-support.js";
import { MODEL_SIGN_IN_HOST_ID_ENV, OPENAI_CHATGPT_PROVIDER_ID } from "./provider-id.js";
import { createChatGptPlanLogin } from "./sign-in.js";

const RESPONSES = "/v1/responses";
let service: FakeChatGpt;

beforeEach(async () => {
  vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, HOST_ID);
  // The installation's own key must never stand in for a person's sign-in.
  vi.stubEnv("OPENAI_API_KEY", "sk-installation-fake");
  service = await FakeChatGpt.create();
  vi.stubGlobal("fetch", service.fetch);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function signedInModels() {
  const credential = await createChatGptPlanLogin()(answering((link) => service.approve(link)));
  const models = piBuiltinModels({
    credentials: new PiRuntimeCredentialStore(OPENAI_CHATGPT_PROVIDER_ID, credential),
  });
  return { credential, models, model: models.getModel(OPENAI_CHATGPT_PROVIDER_ID, "gpt-6.2-sol")! };
}

const context: Context = {
  systemPrompt: "Be brief.",
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: "What is this?" },
        { type: "image", data: "AAAA", mimeType: "image/png" },
      ],
      timestamp: 1,
    },
  ],
  tools: [
    {
      name: "read_page",
      description: "Read a page",
      parameters: { type: "object", properties: { id: { type: "string" } } },
    },
  ],
};

it("sends a run with images, tools and every tuning option as the service accepts it", async () => {
  const { credential, models, model } = await signedInModels();
  const answer = await models
    .streamSimple(model, context, {
      maxTokens: 500,
      temperature: 0.2,
      reasoning: "low",
      cacheRetention: "long",
      sessionId: "session-1",
      metadata: { user_id: "person" },
      // Whatever a caller adds last is still checked.
      onPayload: (payload) => ({ ...(payload as object), user: "person", top_p: 0.5 }),
    })
    .result();
  expect(answer).toMatchObject({ stopReason: "stop", content: [{ type: "text", text: "Done." }] });
  const [call] = service.to(RESPONSES);
  expect(call?.authorization).toBe(`Bearer ${credential.access}`);
  expect(call?.body.reasoning).toMatchObject({ effort: "low" });
  const input = JSON.stringify(call?.body.input);
  expect(input).toContain("read_page");
  expect(input).toContain("Be brief.");
  expect(input).toContain("data:image/png;base64,AAAA");
});

it.each([
  ["signed out", async () => piBuiltinModels()],
  ["signed in", async () => (await signedInModels()).models],
])("never uses an API key, %s", async (_state, prepare) => {
  const models = await prepare();
  const model = models.getModel(OPENAI_CHATGPT_PROVIDER_ID, "gpt-6.2-sol")!;
  const answer = await models
    .streamSimple(model, context, { apiKey: "sk-installation-fake" })
    .result()
    .catch((error: Error): Partial<AssistantMessage> => ({ errorMessage: error.message }));
  expect(answer.errorMessage).toBeTruthy();
  expect(service.to(RESPONSES)).toHaveLength(0);
});

it("has no access of its own while signed out", async () => {
  const models = piBuiltinModels();
  const model = models.getModel(OPENAI_CHATGPT_PROVIDER_ID, "gpt-6.2-sol")!;
  expect(await models.getAuth(model)).toBeUndefined();
});

it("stops an answer already under way when the plan runs out, and pays no other way", async () => {
  const { credential, models, model } = await signedInModels();
  service.failure = "subscription_sharing_usage_limit_exceeded";
  const answer = await models.streamSimple(model, context).result();
  expect(answer.stopReason).toBe("error");
  expect(answer.errorMessage).toContain("usage limit");
  expect(service.to(RESPONSES).map((call) => call.authorization)).toEqual([
    `Bearer ${credential.access}`,
  ]);
});

it.each([
  ["a field", { service_tier: "priority" }],
  ["a cache option", { prompt_cache_options: { mode: "explicit" } }],
  ["one of OpenAI's own tools", { tools: [{ type: "image_generation" }] }],
  [
    "one of OpenAI's own tools among the input",
    { input: [{ type: "additional_tools", role: "developer", tools: [{ type: "mcp" }] }] },
  ],
  ["an item kept at OpenAI", { input: [{ type: "item_reference", id: "msg_1" }] }],
])("never sends %s the service refuses, whoever adds it", async (_name, added) => {
  const { models, model } = await signedInModels();
  const answer = await models
    .streamSimple(model, context, {
      onPayload: (payload) => ({ ...(payload as object), ...added }),
    })
    .result();
  expect(answer).toMatchObject({ stopReason: "stop" });
});

it("reports a used-up plan instead of trying another way to pay", async () => {
  const { models, model } = await signedInModels();
  const usedUp = () =>
    new Response(
      JSON.stringify({
        error: {
          code: "subscription_sharing_usage_limit_exceeded",
          message: "The usage limit has been reached",
        },
      }),
      { status: 429, headers: { "content-type": "application/json" } },
    );
  service.outage(RESPONSES, usedUp, usedUp, usedUp, usedUp);
  const answer = await models.streamSimple(model, context, { maxRetries: 0 }).result();
  expect(answer.stopReason).toBe("error");
  expect(answer.errorMessage).toContain("usage limit");
  expect(new Set(service.calls.map((call) => call.authorization)).size).toBeLessThanOrEqual(2);
});
