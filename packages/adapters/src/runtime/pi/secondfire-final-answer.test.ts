import type { AgentRunRequest, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { markerLine } from "@rakazo/secondfire/work-continuity";
import { expect, it } from "vitest";
import { PiAgentRuntime } from "./pi-runtime.js";
import { createOpenWorkCheck } from "./secondfire-final-answer.js";

const TEXT = ["Two leads came in. ", "Both are new."];

/** Streams one message the model marked with a phase, and returns the text events of the run. */
async function textEvents(phase: string, extra: Partial<AgentRunRequest> = {}) {
  const message = { type: "message", id: "msg", role: "assistant", phase };
  const events: Array<Record<string, unknown> & { type: string }> = [
    { type: "response.created", response: { id: "resp" } },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { ...message, status: "in_progress", content: [] },
    },
    {
      type: "response.content_part.added",
      output_index: 0,
      content_index: 0,
      part: { type: "output_text", text: "", annotations: [] },
    },
    ...TEXT.map((delta) => ({
      type: "response.output_text.delta",
      output_index: 0,
      content_index: 0,
      delta,
    })),
    {
      type: "response.output_item.done",
      output_index: 0,
      item: {
        ...message,
        status: "completed",
        content: [{ type: "output_text", text: TEXT.join(""), annotations: [] }],
      },
    },
    {
      type: "response.completed",
      response: {
        id: "resp",
        status: "completed",
        output: [],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      },
    },
  ];
  const wire = (from: number, to?: number) =>
    new TextEncoder().encode(
      events
        .slice(from, to)
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join(""),
    );
  // The end of the response comes only once its text was seen, as it does while a model writes.
  let end = () => {};
  const runtime = new PiAgentRuntime({
    modelFetch: async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(wire(0, -2));
            end = () => {
              controller.enqueue(wire(-2));
              controller.close();
            };
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  });
  const seen: AgentRuntimeEvent[] = [];
  for await (const event of runtime.run(
    {
      botId: "bot",
      threadId: "thread",
      runId: "run",
      prompt: "Any leads?",
      instructions: "Answer briefly.",
      allowSilentEmpty: true,
      history: [],
      tools: [],
      model: { provider: "openai", id: "gpt-6.3-astra", apiKey: "fixture-key", billing: "api_key" },
      ...extra,
    },
    {
      operationId: "final-answer",
      traceId: "trace",
      spaceId: "space",
      userId: "user",
      signal: new AbortController().signal,
    },
  )) {
    if (event.type !== "text") continue;
    seen.push(event);
    if (seen.length === TEXT.length) end();
  }
  return seen;
}

it("marks text as final while the model still writes the answer it declared final", async () => {
  expect(await textEvents("final_answer", { mayReopenAnswer: async () => false })).toEqual(
    TEXT.map((text) => ({ type: "text", text, final: true })),
  );
});

it("marks nothing for commentary, when open work may add a step, or outside a call", async () => {
  const plain = TEXT.map((text) => ({ type: "text", text }));
  expect(await textEvents("commentary", { mayReopenAnswer: async () => false })).toEqual(plain);
  expect(await textEvents("final_answer", { mayReopenAnswer: async () => true })).toEqual(plain);
  expect(await textEvents("final_answer")).toEqual(plain);
});

it("knows open work of this conversation can add a step after an answer", async () => {
  const check = (loadItems: Parameters<typeof createOpenWorkCheck>[0]["loadItems"]) =>
    createOpenWorkCheck({
      trigger: "user",
      guest: false,
      threadId: "thread-1",
      group: false,
      reserved: false,
      quiet: false,
      scratchpadOffered: true,
      loadItems,
    })();
  expect(await check(async () => [])).toBe(false);
  expect(
    await check(async () => [
      { status: "open", notes: markerLine("in_progress", undefined, { threadId: "thread-1" }) },
    ]),
  ).toBe(true);
  expect(
    await check(async () => {
      throw new Error("no table");
    }),
  ).toBe(true);
});
