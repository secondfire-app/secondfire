import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantMessage, Message, ToolCall } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { SECONDFIRE_FREEFALL_STOPPED_ERROR } from "@secondfire/core";
import { expect, it, vi } from "vitest";
import {
  DENIED_ACTION_ERROR,
  resolveDuplicateEffectGate,
} from "../../approvals/approval-effect.js";
import { messageReplay } from "../../runs/assembly/reply-context.js";
import { pilotRoute } from "../../runs/tools/freefall/pilot-work.js";
import {
  PILOT_ARGUMENTS,
  PILOT_NOT_AVAILABLE,
  PILOT_WAITS,
} from "../../runs/tools/freefall/pilot-work.prompt.js";
import {
  PILOT_RESULT_MARK,
  stepsWithoutPilotWords,
  withoutPilotWords,
} from "../../runs/tools/freefall/saved-results/pilot-result.js";
import {
  bounded,
  keptToolResult,
  TOOL_CALL_TEXT_MAX_CHARS,
} from "../../runs/turn/tool-step-calls.js";
import { restoreTurnCheckpoint, serializeTurnCheckpoint } from "../../runs/turn/turn-checkpoint.js";
import { builtinAgentTools } from "../../tools/builtin.tool-definition.js";
import { toolNotAvailableNote } from "../context/history-replay.prompt.js";
import { toolResultRecoveryNotice } from "../context/tool-result-recovery.prompt.js";
import { PiAgentRuntime } from "./pi-runtime.js";
import { HISTORY_ASSISTANT, NO_USAGE } from "./pi-runtime-history.js";
import { readTurnTranscript } from "./pi-runtime-transcript.js";
import { toolCallBudgetWarning } from "./tools/tool-call-budget.prompt.js";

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
  expect(sent).toContain(PILOT_NOT_AVAILABLE);
  for (const all of [sent, kept]) expect(all).not.toContain("girasole");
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
  expect(sent).toContain(PILOT_NOT_AVAILABLE);
  for (const all of [sent, kept]) expect(all).not.toContain("girasole");
});

// A kept result has its first 700 characters and its last 300.
const cut = (value: string) => bounded(value, TOOL_CALL_TEXT_MAX_CHARS);
const end = `${"Ordine 12. ".repeat(100)}TOTALE-FITTIZIO`;
/** What a job gives now: the mark first, and no words of Freefall's model. */
const now = JSON.stringify({
  ...PILOT_RESULT_MARK,
  ok: true,
  done: ["passo ".repeat(130)],
  page: { title: "Ordini", text: end },
});

/** The result of the job as the model is sent it, by each of the three ways a saved turn is read. */
async function readAgain(result: string) {
  const suspended = restoreTurnCheckpoint(
    serializeTurnCheckpoint({
      version: 1,
      provider: model.provider,
      model: model.id,
      systemPrompt: "",
      pendingToolCallId: "job",
      messages: worked(direct, result),
    }),
    model,
  ).messages;
  const replay = reply(result, [...worked(direct, result), answered]);
  const finished = readTurnTranscript(replay[1]!.transcript);
  const step = replay[1]!.segments![0]!;
  const of = (messages: Message[] = []) =>
    messages.flatMap((message) =>
      message.role === "toolResult"
        ? message.content.map((part) => part.type === "text" && part.text)
        : [],
    )[0];
  return [
    of(suspended),
    of(finished && "messages" in finished ? finished.messages : []),
    "steps" in step ? step.steps[0]!.calls![0]!.result : undefined,
  ];
}

const LONG_WORDS = 'girasole "sì" '.repeat(80);
const before = { ok: true, done: ["passo ".repeat(130)] };

it.each([
  ["with the end of the page after them", cut(old(LONG_WORDS, end))],
  [
    "with another field than the page after them",
    cut(JSON.stringify({ ...before, said: LONG_WORDS, about_page: "Testo tagliato." })),
  ],
  ["at its end", cut(JSON.stringify({ ...before, said: LONG_WORDS }))],
  ["that only has its start", old(LONG_WORDS).slice(0, 400)],
  ["after the product's notice", `${toolResultRecoveryNotice("job")}\n${cut(old(LONG_WORDS))}`],
])("gives nothing of a shortened result of a version before, %s", async (_name, result) => {
  expect(await readAgain(result)).toEqual(Array(3).fill(PILOT_NOT_AVAILABLE));
});

it.each([
  ["the end of the page", cut(now), "TOTALE-FITTIZIO"],
  [
    "the end of its last sentence",
    cut(JSON.stringify({ ...PILOT_RESULT_MARK, ...before, next: `${"Say it. ".repeat(60)}End.` })),
    "End.",
  ],
])("keeps a shortened result of now as it is, with %s", async (_name, result, last) => {
  expect(result).toContain(last);
  expect(await readAgain(result)).toEqual(Array(3).fill(result));
  // A turn's saved copy may say anew that the notice before it has expired.
  for (const again of await readAgain(`${toolResultRecoveryNotice("job")}\n${result}`))
    expect(String(again).endsWith(`\n${result}`)).toBe(true);
});

/** A result as the product saves it with the reply, when a value it must hide opens the JSON. */
const hidden = (said: string) => {
  const text = old(said);
  return keptToolResult(
    {
      name: "pilot_work",
      executionId: "job",
      durationMs: 1,
      result: { content: [{ type: "text", text }] },
    },
    [text.slice(0, '{"ok":true'.length)],
  )!;
};

it.each([
  ["whole", WORDS],
  ["shortened", LONG_WORDS],
])(
  "gives nothing of a %s result of a version before whose start is hidden",
  async (_name, said) => {
    const result = hidden(said);
    expect(result.startsWith("[redacted]")).toBe(true);
    expect(result).toContain("girasole");
    expect(await readAgain(result)).toEqual(Array(3).fill(PILOT_NOT_AVAILABLE));
  },
);

it.each([
  ["a whole result of a version before", old(WORDS)],
  ["a whole one that had no words", JSON.stringify({ ok: true, done: [] })],
  ["an error nobody listed", "Something broke."],
  ["a no with words after it", `${JSON.stringify({ error: DENIED_ACTION_ERROR })} girasole`],
])("gives nothing of %s", async (_name, result) => {
  expect(await readAgain(result)).toEqual(Array(3).fill(PILOT_NOT_AVAILABLE));
});

const denied = resolveDuplicateEffectGate({ status: "denied" }, "pilot_work");
const no = JSON.stringify(denied.action === "return" && denied.result);
const warning = toolCallBudgetWarning(2, 50);

it.each([
  ["the person's no", no],
  ["their Stop", JSON.stringify({ error: SECONDFIRE_FREEFALL_STOPPED_ERROR, stopped: true })],
  ["a command that is not there", "pilot_work is not available. Use a name find_tool lists."],
  ["a no replayed with Pilot off", `${no}${toolNotAvailableNote("pilot_work")}`],
  ["a no with the budget's warning", `${no}\n${warning}`],
  ["the sentence that stands for a result", PILOT_NOT_AVAILABLE],
  ["a result of now", now],
  ["a note of waiting of now", JSON.stringify({ ...PILOT_RESULT_MARK, note: PILOT_WAITS })],
])("leaves %s as it is", async (_name, result) => {
  expect(await readAgain(result)).toEqual(Array(3).fill(result));
});

it("marks a short refusal, so it stays readable", async () => {
  const request = { name: "pilot_work", args: {} };
  const refused = await pilotRoute(
    {} as Parameters<typeof pilotRoute>[0],
    request as Parameters<typeof pilotRoute>[1],
    undefined,
    async () => undefined,
  );
  const result = JSON.stringify(refused);
  expect(result).toBe(JSON.stringify({ ...PILOT_RESULT_MARK, error: PILOT_ARGUMENTS }));
  expect(await readAgain(result)).toEqual(Array(3).fill(result));
});

it("leaves another tool's result that holds the word", () => {
  const result = '{"said":"girasole","rest":"cut';
  const call = { id: "job", name: "list_files", arguments: {} };
  const messages = worked(call, result);
  expect(withoutPilotWords(messages)).toEqual(messages);
  const steps = [{ label: "File", count: 1, tool: "list_files", calls: [{ result }] }];
  const segments = [{ steps }] as Parameters<typeof stepsWithoutPilotWords>[0];
  expect(stepsWithoutPilotWords(segments)).toEqual(segments);
});
