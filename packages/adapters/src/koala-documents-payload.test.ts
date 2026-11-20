import type { Api, Context, Model, ProviderStreams } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { describe, expect, it } from "vitest";
import {
  KOALA_DOCUMENT_NOT_SENT,
  KOALA_PDF_READING_PURPOSE,
  koalaDocumentPayload,
  koalaModelReadsPdf,
  koalaProviderReadsPdf,
} from "./koala-documents-payload.js";
import type { KoalaGatewayCall } from "./koala-model-gateway.js";
import { KoalaModelGateway, koalaAdmitAllRule } from "./koala-model-gateway.js";
import { observedPiStream } from "./runtime/pi/usage/pi-usage.js";

// Koala fork, 20/11/2026: a PDF the agent reads with read_attachment reaches Claude and OpenAI as
// the PDF itself, through Koala Gateway, and never reaches a model that cannot read it.

const PDF = Buffer.from("%PDF-1.4\n% invented three-page fixture\n").toString("base64");
const model = (provider: string, api: Api): Model<Api> => ({
  provider,
  id: `${provider}-fixture`,
  name: "Fixture",
  api,
  baseUrl: "https://model.example.test/v1",
  reasoning: false,
  input: ["text", "image"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 200_000,
  maxTokens: 256,
});

const context: Context = {
  systemPrompt: "Fixture agent.",
  messages: [
    { role: "user", content: "Analizza il bilancio allegato.", timestamp: 1 },
    {
      role: "assistant",
      provider: "fixture",
      model: "fixture",
      api: "anthropic-messages",
      content: [
        {
          type: "toolCall",
          id: "call_1",
          name: "read_attachment",
          arguments: { file: "bilancio.pdf" },
        },
      ],
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "toolUse",
      timestamp: 2,
    },
    {
      role: "toolResult",
      toolCallId: "call_1",
      toolName: "read_attachment",
      content: [
        { type: "text", text: 'Attachment "bilancio.pdf" (PDF, 3 pages) follows whole.' },
        { type: "image", data: PDF, mimeType: "application/pdf" },
      ],
      isError: false,
      timestamp: 3,
    },
  ],
};

function sse(api: Api) {
  if (api === "anthropic-messages") {
    const events = [
      {
        type: "message_start",
        message: {
          id: "fixture",
          type: "message",
          role: "assistant",
          model: "fixture",
          content: [],
          stop_reason: null,
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 0 } },
      { type: "message_stop" },
    ];
    return events
      .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      .join("");
  }
  const response =
    api === "openai-completions"
      ? {
          id: "fixture",
          choices: [
            { index: 0, delta: { role: "assistant", content: "Ok" }, finish_reason: "stop" },
          ],
        }
      : {
          type: "response.completed",
          response: {
            id: "fixture",
            status: "completed",
            output: [],
            usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
          },
        };
  return `data: ${JSON.stringify(response)}\n\ndata: [DONE]\n\n`;
}

/** Sends the context through the run's own model path; returns the wire body and the record. */
async function send(api: ProviderStreams, target: Model<Api>) {
  // Admission by catalog and level has its own suites; here the gateway records what it is asked.
  const decisions: KoalaGatewayCall[] = [];
  const gateway = new (class extends KoalaModelGateway {
    override async begin(call: KoalaGatewayCall) {
      decisions.push(call);
      return async () => {};
    }
  })({ begin: async () => {}, end: async () => {} }, koalaAdmitAllRule);
  let body = "";
  const stream = observedPiStream(
    { streamSimple: api.streamSimple } as unknown as Parameters<typeof observedPiStream>[0],
    target,
    context,
    {
      apiKey: "fake-fixture-key",
      maxRetries: 0,
      fetch: async (_input, init) => {
        body = String(init?.body);
        return new Response(sse(target.api), { headers: { "content-type": "text/event-stream" } });
      },
    },
    () => {},
    undefined,
    undefined,
    {
      gatewayScope: {
        gateway,
        actor: { userId: "persona-inventata", spaceId: "spazio-inventato" },
        method: "api-key",
        purpose: "answer",
      },
    },
  );
  for await (const _event of stream) {
  }
  const result = await stream.result();
  expect(result.errorMessage ?? "").toBe("");
  return { body: JSON.parse(body) as Record<string, unknown>, decisions };
}

describe("PDF attachments on the wire", () => {
  it("sends Claude the PDF as a document block inside the tool result, through the Gateway", async () => {
    const { body, decisions } = await send(
      anthropicMessagesApi(),
      model("anthropic", "anthropic-messages"),
    );
    const wire = JSON.stringify(body);
    expect(wire).toContain(
      JSON.stringify({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: PDF },
      }).slice(0, -1),
    );
    expect(wire).not.toContain('"type":"image"');
    expect(decisions).toEqual([
      expect.objectContaining({
        purpose: KOALA_PDF_READING_PURPOSE,
        provider: "anthropic",
        spaceId: "spazio-inventato",
      }),
    ]);
  });

  it("sends OpenAI the PDF as an input file in the function output", async () => {
    const { body, decisions } = await send(
      openAIResponsesApi(),
      model("openai", "openai-responses"),
    );
    const output = (body.input as Array<Record<string, unknown>>).find(
      (item) => item.type === "function_call_output",
    );
    expect(output?.output).toEqual(
      expect.arrayContaining([
        {
          type: "input_file",
          filename: "allegato.pdf",
          file_data: `data:application/pdf;base64,${PDF}`,
        },
      ]),
    );
    expect(JSON.stringify(body)).not.toContain("input_image");
    expect(decisions[0]?.purpose).toBe(KOALA_PDF_READING_PURPOSE);
  });

  it("never sends the PDF to a model that cannot read it: it gets the note instead", async () => {
    const { body, decisions } = await send(
      openAICompletionsApi(),
      model("openrouter", "openai-completions"),
    );
    const wire = JSON.stringify(body);
    expect(wire).not.toContain("application/pdf");
    expect(wire).not.toContain(PDF);
    expect(wire).toContain(KOALA_DOCUMENT_NOT_SENT.slice(1, 40));
    expect(decisions[0]?.purpose).toBe("answer");
  });
});

describe("who reads PDFs", () => {
  it("picks Claude and OpenAI's own API, never a subscription or a compatible endpoint", () => {
    expect(koalaProviderReadsPdf("anthropic")).toBe(true);
    expect(koalaProviderReadsPdf("openai")).toBe(true);
    expect(koalaProviderReadsPdf("azure-openai-responses")).toBe(true);
    for (const provider of ["openai-codex", "openrouter", "xai", "google", "local", null])
      expect(koalaProviderReadsPdf(provider)).toBe(false);
    expect(koalaModelReadsPdf(model("anthropic", "anthropic-messages"))).toBe(true);
    expect(koalaModelReadsPdf(model("minimax", "anthropic-messages"))).toBe(false);
    expect(koalaModelReadsPdf(model("openai-codex", "openai-codex-responses"))).toBe(false);
    expect(koalaModelReadsPdf({ ...model("openai", "openai-responses"), input: ["text"] })).toBe(
      false,
    );
  });

  it("leaves a payload without PDFs untouched, object for object", () => {
    const payload = { messages: [{ role: "user", content: [{ type: "image", source: {} }] }] };
    expect(koalaDocumentPayload("anthropic-messages", payload)).toBe(payload);
  });
});
