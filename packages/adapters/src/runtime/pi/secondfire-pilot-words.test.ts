import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantMessage, Message, ToolCall } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { expect, it, vi } from "vitest";
import { messageReplay } from "../../runs/assembly/reply-context.js";
import { bounded, TOOL_CALL_TEXT_MAX_CHARS } from "../../runs/turn/tool-step-calls.js";
import { serializeTurnCheckpoint } from "../../runs/turn/turn-checkpoint.js";
import { builtinAgentTools } from "../../tools/builtin.tool-definition.js";
import { PiAgentRuntime } from "./pi-runtime.js";
import { HISTORY_ASSISTANT, NO_USAGE } from "./pi-runtime-history.js";

const model = {
  provider: "openai-compatible",
  id: "fixture",
  baseUrl: "http://127.0.0.1:9/v1",
  allowPrivateEndpoint: true,
  contextWindow: 128_000,
  maxTokens: 1024,
} as const;
const WORDS = 'La parola è "girasole", ed è girasole';
/** What a version before saved of a job, in the order it had. */
const old = (said: string, text = "Ordine 12") =>
  JSON.stringify({ ok: true, done: ["aperto l'ordine"], said, page: { title: "Ordini", text } });

const calls = (...content: Array<Omit<ToolCall, "type">>): AssistantMessage => ({
  ...HISTORY_ASSISTANT,
  role: "assistant",
  content: content.map((call) => ({ type: "toolCall", ...call })),
  usage: structuredClone(NO_USAGE),
  stopReason: "toolUse",
  timestamp: 1,
});
const job = { task: "Leggi l'ordine", url: "https://shop.example" };
const direct = { id: "job", name: "pilot_work", arguments: job };
const wrapped = { id: "job", name: "use_tool", arguments: { name: "pilot_work", arguments: job } };
/** The turn up to the job, and its result as it was kept. */
const worked = (call: Omit<ToolCall, "type">, text = old(WORDS)): Message[] => [
  { role: "user", content: "Leggi l'ordine e poi i file", timestamp: 1 },
  calls(call),
  {
    role: "toolResult",
    toolCallId: "job",
    toolName: call.name,
    content: [{ type: "text", text }],
    details: JSON.parse(old(WORDS)),
    isError: false,
    timestamp: 2,
  },
];

const text = async (folder: string): Promise<string> =>
  (
    await Promise.all(
      (
        await readdir(folder, { withFileTypes: true })
      ).map((entry) => {
        const path = join(folder, entry.name);
        return entry.isDirectory() ? text(path) : readFile(path, "utf8");
      }),
    )
  ).join("\n");

/** One turn with Pilot off: everything the model was sent, and everything the session log kept. */
async function turn(request: Partial<AgentRunRequest>) {
  vi.stubEnv("PI_SESSION_RECORDING", "true");
  const folder = await mkdtemp(join(tmpdir(), "pilot-words-"));
  const sent: string[] = [];
  const executeTool = vi.fn(async () => ({ entries: [] }));
  try {
    const runtime = new PiAgentRuntime({
      sessionRoot: folder,
      modelFetch: async (_input, init) => {
        sent.push(String(init?.body));
        const choice = { index: 0, delta: { content: "Ok." }, finish_reason: "stop" };
        return new Response(
          `data: ${JSON.stringify({ id: "1", choices: [choice] })}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    const events = runtime.run(
      {
        botId: "bot",
        threadId: "thread",
        runId: "run",
        prompt: "E adesso?",
        instructions: "",
        history: [],
        tools: builtinAgentTools.filter(({ name }) => name === "list_files"),
        model,
        executeTool,
        ...request,
      },
      {
        operationId: "words",
        traceId: "words",
        spaceId: "space",
        userId: "user",
        signal: new AbortController().signal,
      },
    );
    for await (const _event of events);
    return { sent: sent.join("\n"), kept: await text(folder), executeTool };
  } finally {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  }
}

it.each([
  ["called by name", direct],
  ["called through use_tool", wrapped],
])("resumes on another tool's yes without the words of an old job %s", async (_name, call) => {
  const pending = { id: "files", name: "list_files", arguments: { path: "" } };
  const { sent, kept, executeTool } = await turn({
    turnCheckpoint: serializeTurnCheckpoint({
      version: 1,
      provider: model.provider,
      model: model.id,
      systemPrompt: "",
      pendingToolCallId: "files",
      messages: [...worked(call), calls(pending)],
    }),
  });
  expect(executeTool).toHaveBeenCalledOnce();
  for (const all of [sent, kept]) {
    expect(all).toContain("Ordine 12");
    expect(all).not.toContain("girasole");
  }
});

const reply = (result: string, transcript?: Message[]) => {
  const replay = messageReplay({
    id: "reply",
    threadId: "thread",
    role: "bot",
    blocks: [
      { kind: "steps", steps: [{ label: "Pilot", count: 1 }] },
      { kind: "text", text: "Fatto." },
    ],
    toolHistory: JSON.stringify({
      steps: [{ tool: "pilot_work", calls: [{ arguments: JSON.stringify(job), result }] }],
      ...(transcript && {
        transcript: JSON.stringify({ version: 1, represents: ["ask"], messages: transcript }),
      }),
    }),
  });
  return [
    { id: "ask", role: "user", content: "Leggi l'ordine e poi i file" },
    { id: "reply", role: "assistant", content: "Fatto.", ...replay },
  ] as AgentRunRequest["history"];
};
const answered: AssistantMessage = {
  ...calls(),
  content: [{ type: "text", text: "Fatto." }],
  stopReason: "stop",
};
const pilot = builtinAgentTools.filter(({ name }) => name === "pilot_work");

it.each([
  ["as it was sent", pilot],
  ["from its steps, with Pilot off", builtinAgentTools.filter(({ name }) => name === "list_files")],
])("reads a finished turn again %s, without the words", async (_name, tools) => {
  const history = reply(old(WORDS), [...worked(direct), answered]);
  const { sent, kept } = await turn({ history, tools });
  for (const all of [sent, kept]) {
    expect(all).toContain("Ordine 12");
    expect(all).not.toContain("girasole");
  }
});

it("leaves out what a cut left of the words, and only that", async () => {
  // A kept result has its first 700 characters and its last 300.
  const cut = (value: string) => bounded(value, TOOL_CALL_TEXT_MAX_CHARS);
  const long = 'girasole "sì" '.repeat(80);
  const early = JSON.stringify({ ok: true, done: ["passo ".repeat(130)], said: long });
  const middle = `${early.slice(0, -1)},"page":{"text":"Ordine 12"}}`;
  for (const result of [
    cut(old(long)),
    cut(middle),
    cut(early),
    // The cut takes the sign before a quote of theirs.
    ...Array.from({ length: 14 }, (_, more) => cut(old(`${long}${"x".repeat(more)}`))),
    ...Array.from({ length: 14 }, (_, more) => cut(middle.replace("ok", "k".repeat(more)))),
    old(long).slice(0, 400),
  ])
    expect(JSON.stringify(reply(result)), result).not.toContain("girasole");

  // The page may say the same, also as if it were the field.
  const page = `Il campo "said":"girasole" ${"Ordine 12. ".repeat(100)}girasole`;
  const { said: _, ...now } = JSON.parse(old("", page));
  for (const result of [JSON.stringify(now), cut(JSON.stringify(now))])
    expect(reply(result)[1]!.segments).toMatchObject([{ steps: [{ calls: [{ result }] }] }, {}]);
});
