import { zstdDecompressSync } from "node:zlib";
import type { AgentRunModel, AgentRunRequest, AgentRuntimeEvent } from "@secondfire/adapter-kit";
import { expect, it, vi } from "vitest";
import { builtinAgentTools } from "../../tools/builtin.tool-definition.js";
import { PiAgentRuntime } from "./pi-runtime.js";

const NOTE = "Already sent before the restart: one email.";
const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "fixture-account" } };
const codex: AgentRunModel = {
  provider: "openai-codex",
  id: "gpt-5.3-codex",
  connectionId: "codex-account",
  oauth: {
    credential: {
      type: "oauth",
      access: `fake.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.fake`,
      refresh: "fixture-refresh",
      expires: 9999999999999,
      accountId: "fixture-account",
    },
  },
};
const claude: AgentRunModel = {
  provider: "anthropic",
  id: "claude-sonnet-5-6", // SECONDFIRE: model-catalog
  connectionId: "claude-account",
  apiKey: "fixture-key",
};

type Step = "fail" | "done" | { call: string };
const sse = (events: { type: string }[]) =>
  new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );

/** What Codex or Claude answers on the wire: a list_files call for this path, or the reply. */
function answer(url: string, step: Exclude<Step, "fail">) {
  const args = JSON.stringify({ path: step === "done" ? "" : step.call });
  if (url.includes("anthropic")) {
    const usage = { input_tokens: 1, output_tokens: 1 };
    const message = { id: "msg", type: "message", role: "assistant", content: [], usage };
    return sse([
      { type: "message_start", message } as never,
      {
        type: "content_block_start",
        index: 0,
        content_block:
          step === "done"
            ? { type: "text", text: "" }
            : { type: "tool_use", id: `toolu_${step.call}`, name: "list_files", input: {} },
      } as never,
      {
        type: "content_block_delta",
        index: 0,
        delta:
          step === "done"
            ? { type: "text_delta", text: "Done." }
            : { type: "input_json_delta", partial_json: args },
      } as never,
      { type: "content_block_stop", index: 0 } as never,
      {
        type: "message_delta",
        delta: { stop_reason: step === "done" ? "end_turn" : "tool_use" },
        usage,
      } as never,
      { type: "message_stop" },
    ]);
  }
  const item =
    step === "done"
      ? {
          type: "message",
          id: "msg_1",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: "Done.", annotations: [] }],
        }
      : {
          type: "function_call",
          id: `fc_${step.call}`,
          call_id: `call_${step.call}`,
          name: "list_files",
          arguments: args,
          status: "completed",
        };
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
  return sse([
    { type: "response.created", response: { id: "resp", status: "in_progress" } } as never,
    { type: "response.output_item.added", output_index: 0, item } as never,
    { type: "response.output_item.done", output_index: 0, item } as never,
    {
      type: "response.completed",
      response: { id: "resp", status: "completed", output: [item], usage },
    } as never,
  ]);
}

/** Real Pi serializers and transports; only the network is ours. */
async function resumed(model: AgentRunModel, steps: Step[], backup?: AgentRunModel) {
  const asked: { url: string; body: string }[] = [];
  const order: string[] = [];
  const runtime = new PiAgentRuntime({
    modelFetch: async (input, init) => {
      const request = new Request(input, init);
      const bytes = Buffer.from(await request.arrayBuffer());
      const zstd = request.headers.get("content-encoding") === "zstd";
      asked.push({ url: request.url, body: (zstd ? zstdDecompressSync(bytes) : bytes).toString() });
      const step = steps.shift();
      if (!step) throw new Error("Unexpected model request");
      if (step === "fail")
        return Response.json({ error: { message: "Request too large" } }, { status: 413 });
      return answer(request.url, step);
    },
  });
  const stopping = new AbortController();
  const input: AgentRunRequest = {
    botId: "bot",
    threadId: "thread",
    runId: `earlier-${model.provider}-${Boolean(backup)}`,
    prompt: "Remind them",
    instructions: "",
    history: [],
    tools: builtinAgentTools.filter(({ name }) => name === "list_files"),
    model,
    yieldSignal: stopping.signal,
    executeTool: async (_name, args) => {
      order.push(String(args.path));
      stopping.abort();
      return { entries: [] };
    },
  };
  const run = async (request: AgentRunRequest) => {
    const events: AgentRuntimeEvent[] = [];
    for await (const event of runtime.run(request, {})) {
      events.push(event);
      if (event.type === "yielded") event.answer(true);
    }
    return events;
  };
  const saved = (await run(input)).find((event) => event.type === "yielded");
  expect(saved?.checkpoint).toBeDefined();
  asked.length = 0;
  const take = vi.fn(() => {
    order.push("take");
    return take.mock.calls.length === 1 ? NOTE : undefined;
  });
  const events = await run({
    ...input,
    ...(backup ? { fallbackModels: [backup], resolveFallbackModel: async () => backup } : {}),
    yieldSignal: undefined,
    turnCheckpoint: saved?.checkpoint,
    secondfireEarlierActions: { hold: () => order.push("hold"), take },
  } as AgentRunRequest);
  return { asked, order, events };
}
const lists = (body: string) => body.split(NOTE).length - 1;

it.each([
  ["Codex", codex, [1, 1]],
  // Anthropic keeps the conversation, so a later request holds only what is new.
  ["Claude", claude, [1, 0]],
])("%s reads the list once when it takes up a saved turn, and works", async (_, model, held) => {
  const { asked, order, events } = await resumed(model, [{ call: "a" }, { call: "b" }, "done"]);
  expect(asked.map(({ body }) => lists(body))).toEqual(held);
  expect(order).toEqual(["a", "hold", "take", "b"]);
  expect(events).toContainEqual(expect.objectContaining({ type: "done", text: "Done." }));
});

it("the backup model reads the list when the first model fails on a saved turn", async () => {
  const { asked, order } = await resumed(
    codex,
    [{ call: "a" }, "fail", { call: "b" }, "done"],
    claude,
  );
  expect(asked[0]!.url).toContain("codex");
  const backup = asked.filter(({ url }) => url.includes("anthropic"));
  expect(backup.map(({ body }) => lists(body))).toEqual([1, 0]);
  expect(order).toEqual(["a", "hold", "take", "b"]);
});
