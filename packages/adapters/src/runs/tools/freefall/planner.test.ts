import { once } from "node:events";
import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunModel } from "@rakazo/adapter-kit";
import { createStreamingRedactor } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../../assembly/run-context.js";

// The "Freefall navigation" job points this at the packaged engine. Without it only the bridge runs.
const engine = process.env.SECONDFIRE_FREEFALL_WORKER;
const JPEG =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AR//Z";
const LABELS = ["Vendite", "Clienti"];
const LOCAL = { provider: "local", id: "local-vision" };
const run = { spaceId: "space-1", botId: "bot-1", userId: "user-1" };

type Check = (response: ServerResponse, body: string) => void | Promise<void>;
type Lent = { endpoint: string; model: string; token: string };

const reply = (response: ServerResponse, content: string) => {
  response.writeHead(200, { "content-type": "text/event-stream" });
  for (const choice of [
    { delta: { content }, finish_reason: null },
    { delta: {}, finish_reason: "stop" },
  ])
    response.write(`data: ${JSON.stringify({ id: "1", choices: [{ index: 0, ...choice }] })}\n\n`);
  response.end("data: [DONE]\n\n");
};
/** Answers the one question a check asks. */
const answer = (response: ServerResponse, body: string, score: number) => {
  const { name } = JSON.parse(JSON.parse(body).messages[1].content.at(-1).text).questions[0];
  reply(response, JSON.stringify({ answers: [{ name, probability: 0, score }] }));
};

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const undo of cleanup.splice(0)) undo();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A keyless local server, and the model Freefall gets while that server drives the bot's turn. */
async function local(
  check: Check,
  work: (lent: Lent, signal: AbortSignal, failed: () => boolean) => Promise<void>,
) {
  const calls: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    calls.push(text);
    if (!text.includes("Evaluate each question")) return reply(response, "press #1\npress #2\n");
    await check(response, text);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const direct = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  for (const [name, value] of Object.entries({
    SECONDFIRE_PILOT: "1",
    SECONDFIRE_COMPUTER_LAB: "1",
    SECONDFIRE_FREEFALL_BOTS: JSON.stringify([run]),
    RAKAZO_LOCAL_MODELS_URL: direct,
    RAKAZO_LOCAL_MODELS: LOCAL.id,
    RAKAZO_LOCAL_VISION_MODELS: LOCAL.id,
    RAKAZO_LOCAL_MODELS_API_KEY: "",
  }))
    vi.stubEnv(name, value);
  // The model catalog reads the environment once.
  vi.resetModules();
  const { guardedPilotRuntime } = await import("@rakazo/secondfire/runtime");
  const { freefallModel } = await import("./planner.js");
  const secrets: string[] = [];
  const ctx = {
    run,
    secrets,
    state: { reply: { pendingProgress: "", redactor: createStreamingRedactor(secrets) } },
    deps: {
      prisma: {
        $queryRaw: async () => [{ activation: "on-1", created_at: new Date(0) }],
      },
    },
  } as unknown as RunContext;
  const done = new AbortController();
  cleanup.push(() => done.abort());
  const runtime = guardedPilotRuntime(
    {
      describe: () => {
        throw new Error("unexpected describe");
      },
      abort: async () => {},
      async *run() {
        const lent = await freefallModel(ctx, done.signal, () => done.abort());
        if (!lent) throw new Error("No model");
        await work(lent, done.signal, () => done.signal.aborted);
        yield { type: "done", text: "" };
      },
    },
    async () => true,
  );
  const request = {
    ...run,
    threadId: "thread-1",
    runId: "run-1",
    prompt: "",
    instructions: "",
    history: [],
    tools: [],
    model: LOCAL as AgentRunModel,
  };
  for await (const _ of runtime.run(request, run));
  return { calls, direct };
}

describe("a keyless local model", () => {
  const checkCall = (lent: Lent) =>
    fetch(`${lent.endpoint}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${lent.token}` },
      body: JSON.stringify({
        model: lent.model,
        stream: true,
        max_tokens: 600,
        messages: [
          { role: "system", content: "Evaluate each question" },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${JPEG}` } },
              {
                type: "text",
                text: JSON.stringify({ questions: [{ name: "step_done", type: "predicate" }] }),
              },
            ],
          },
        ],
      }),
    }).then((response) => response.text());

  it("still gets the pictures itself, through the bridge", async () => {
    const elsewhere: string[] = [];
    const { calls, direct } = await local(
      (response, body) => answer(response, body, 0),
      async (lent) => {
        expect(lent.token).toMatch(/^[\w-]{43}$/);
        elsewhere.push(lent.endpoint);
        expect(await checkCall(lent)).toContain("[DONE]");
      },
    );
    expect(elsewhere).not.toContain(direct);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(JPEG);
  });

  it.each<[string, Check]>([
    ["fails", (response) => void response.writeHead(400).end("{}")],
    ["cannot be read", (response) => reply(response, "I cannot help with that.")],
    ["never ends", () => {}],
  ])("ends the session when a safety check %s", async (_name, check) => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => timeout(ms === 30_000 ? 200 : ms));
    await local(check, async (lent, _signal, failed) => {
      await expect(checkCall(lent)).rejects.toThrow();
      expect(failed()).toBe(true);
    });
  });
});

describe.skipIf(!engine)("the packaged Freefall on a keyless local model", () => {
  /** Plays Secondfire's side of a session and counts the clicks Freefall asks for. */
  async function clicks(check: Check) {
    let count = 0;
    const { calls } = await local(check, async (lent, signal) => {
      const { planner } = await import("./planner.js");
      const task = `Open ${LABELS.join(", then ")}`;
      const session = planner(signal, { ...lent, order: [1, 2], labels: LABELS, task }, engine);
      try {
        for await (const line of session.lines) {
          const { status } = JSON.parse(line);
          if (status === "capture") session.send({ frames: LABELS.map(() => JPEG) });
          else if (status === "press") {
            count++;
            session.send({ verified: true });
          } else break;
        }
      } finally {
        session.close();
      }
    });
    // Without a check in flight, no click would prove nothing.
    expect(calls.some((text) => text.includes("Evaluate each question"))).toBe(true);
    return count;
  }

  it("clicks what a finished check allows", async () => {
    expect(await clicks((response, body) => answer(response, body, 0))).toBe(2);
  });

  it.each<[string, Check]>([
    ["fails", (response) => void response.writeHead(400).end("{}")],
    ["cannot be read", (response) => reply(response, "I cannot help with that.")],
    // Later than Freefall's own limit, past which it would decide from keywords.
    ["is slow and says no", (response, body) => sleep(3000).then(() => answer(response, body, 4))],
  ])("never clicks when a safety check %s", async (_name, check) => {
    expect(await clicks(check)).toBe(0);
  });
});
