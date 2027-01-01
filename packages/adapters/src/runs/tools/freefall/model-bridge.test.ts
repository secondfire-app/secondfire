import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import type { AgentRunModel, AgentRunRequest, AgentRuntimeEvent } from "@secondfire/adapter-kit";
import { ClientError } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { createLogger, createTestSink, getLogger, installLogger } from "@secondfire/logging";
import type { PilotTurn } from "@secondfire/secondfire/runtime";
import { guardedPilotRuntime, pilotTurn } from "@secondfire/secondfire/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerClaudeCodeProvider } from "../../../providers/cli-model/claude-code/provider.js";
import {
  answering,
  FakeChatGpt,
  HOST_ID,
} from "../../../providers/model/openai-chatgpt/fake-service.test-support.js";
import { createChatGptPlanLogin } from "../../../providers/model/openai-chatgpt/sign-in.js";
import { createRuntimeModels } from "../../../runtime/pi/pi-runtime-models.js";
import { withRuntimeModels } from "../../../runtime/pi/pi-runtime-scope.js";
import { shutdownPiTelemetry, withPiTelemetry } from "../../../runtime/pi/usage/pi-telemetry.js";
import { openModelBridge } from "./model-bridge.js";
import { lowestThinkingLevel, modelCall, visionTarget } from "./model-call.js";

const KEY = "sk-example-only-key";
const PIXELS = Buffer.from("invented screen pixels").toString("base64");
const PROMPT = "Open the invented Vendite tab";
const REPLY = "press #1\npress #2\n";
type Usage = Extract<AgentRuntimeEvent, { type: "usage" }>;
type Wire = { headers: IncomingMessage["headers"]; text: string; body: Record<string, unknown> };
type Answer = (response: ServerResponse, call: Wire) => void | Promise<void>;

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  vi.unstubAllEnvs();
});

async function serve(handle: (request: IncomingMessage, response: ServerResponse) => unknown) {
  const server = createServer(handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const sse = (response: ServerResponse, content?: string, finish: string | null = null) => {
  if (!response.headersSent) response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(
    `data: ${JSON.stringify({ id: "1", choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}\n\n`,
  );
};
const finish = (response: ServerResponse, content: string, reason = "stop") => {
  sse(response, content);
  sse(response, undefined, reason);
  response.write(
    'data: {"id":"1","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n',
  );
  response.end("data: [DONE]\n\n");
};

/** A model server and a real guarded turn; `work` runs where a tool call would. */
async function turn(
  answer: Answer,
  work: (turn: PilotTurn) => Promise<void>,
  options: {
    model?: Partial<AgentRunModel>;
    authorize?: () => Promise<void>;
    onUsage?: (event: Usage) => Promise<void>;
  } = {},
) {
  const calls: Wire[] = [];
  const url = await serve(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    const call = { headers: request.headers, text, body: JSON.parse(text) };
    calls.push(call);
    await answer(response, call);
  });
  const model: AgentRunModel = {
    provider: "openai-compatible",
    id: "vision-fixture",
    apiKey: KEY,
    baseUrl: `${url}/v1`,
    allowPrivateEndpoint: true,
    acceptsImages: true,
    billing: "custom_endpoint",
    ...options.model,
  };
  const runtime = guardedPilotRuntime(
    {
      describe: () => {
        throw new Error("unexpected describe");
      },
      abort: async () => {},
      async *run() {
        const current = pilotTurn();
        if (!current) throw new Error("No guarded turn");
        await work(current);
        yield { type: "done", text: "" };
      },
    },
    async () => false,
    { enabled: true },
    async () => options.authorize?.() as Promise<undefined>,
  );
  const request = {
    botId: "bot-1",
    threadId: "thread-1",
    runId: "run-1",
    prompt: "",
    instructions: "",
    history: [],
    tools: [],
    model,
    onUsage: options.onUsage,
  };
  await withPiTelemetry(request, async () => {
    for await (const _ of runtime.run(request, { userId: "user-1", spaceId: "space-1" }));
  });
  return calls;
}

type Bridge = NonNullable<Awaited<ReturnType<typeof openModelBridge>>>;
async function open(current: PilotTurn, allowed = async () => true) {
  const stop = new AbortController();
  cleanup.push(() => stop.abort());
  const failed = vi.fn();
  const bridge = await openModelBridge(current, allowed, stop.signal, failed);
  if (!bridge) throw new Error("No bridge");
  return { bridge, stop, failed };
}

function ask(
  bridge: Bridge,
  change: Record<string, unknown> = {},
  token = bridge.token,
  signal?: AbortSignal,
) {
  return fetch(`${bridge.endpoint}/chat/completions`, {
    method: "POST",
    signal,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: bridge.model,
      stream: true,
      max_tokens: 600,
      temperature: 0.2,
      stream_options: { include_usage: true },
      messages: [
        { role: "system", content: "Plan" },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${PIXELS}` } },
            { type: "text", text: PROMPT },
          ],
        },
      ],
      ...change,
    }),
  });
}

/** A connection from any local program. */
function knock(bridge: Bridge) {
  const socket = connect(Number(new URL(bridge.endpoint).port), "127.0.0.1");
  socket.on("error", () => {});
  socket.resume();
  cleanup.push(() => socket.destroy());
  return socket;
}

/** What Freefall gets when a call goes wrong: the connection drops, after the session was told. */
async function lost(bridge: Bridge, failed: () => void, change = {}) {
  let body = "";
  const reply = async () => {
    const response = await ask(bridge, change);
    for await (const part of response.body!) body += Buffer.from(part).toString();
  };
  await expect(reply()).rejects.toThrow();
  expect(failed).toHaveBeenCalledOnce();
  for (const end of ["[DONE]", '"stop"', KEY]) expect(body).not.toContain(end);
  await expect(ask(bridge)).rejects.toThrow();
  return body;
}

const said = (body: string) =>
  body
    .split("\n\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)).choices?.[0]?.delta.content ?? "")
    .join("");

describe("Freefall model bridge", () => {
  it("streams the bot's own model as it writes and keeps its key to itself", async () => {
    let token = "";
    const held = deferred();
    const calls = await turn(
      async (response) => {
        sse(response, "press #1\n");
        await held.promise;
        finish(response, "press #2\n");
      },
      async (current) => {
        const { bridge } = await open(current);
        const response = await ask(bridge);
        const reader = response.body!.getReader();
        // The first command is usable while the model is still writing.
        const first = new TextDecoder().decode((await reader.read()).value);
        expect(said(first)).toBe("press #1\n");
        held.resolve();
        let rest = "";
        for (let part = await reader.read(); !part.done; part = await reader.read())
          rest += new TextDecoder().decode(part.value);
        expect(said(rest)).toBe("press #2\n");
        expect(rest).toContain("[DONE]");
        expect(JSON.stringify([bridge, first, rest, [...response.headers]])).not.toContain(KEY);
        token = bridge.token;
      },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(calls)).not.toContain(token);
    expect(calls[0]?.body).toMatchObject({
      model: "vision-fixture",
      stream: true,
      temperature: 0.2,
    });
    expect(calls[0]?.text).toContain(`data:image/jpeg;base64,${PIXELS}`);
    expect(calls[0]?.text).toContain(PROMPT);
    expect(calls[0]?.body.max_tokens ?? calls[0]?.body.max_completion_tokens).toBe(600);
  });

  it.each<[string, Answer]>([
    ["a refused request", (response) => void response.writeHead(400).end(`{"error":"${KEY}"}`)],
    ["an empty reply", (response) => finish(response, "")],
    ["blank text", (response) => finish(response, " \n")],
    ["a cut reply", (response) => finish(response, "click 640 3", "length")],
    ["a reply past the limit", (response) => finish(response, "press #1 ".repeat(400))],
    [
      "a lost connection",
      (response) => {
        sse(response, "click 640 3");
        setTimeout(() => response.destroy(), 20);
      },
    ],
  ])("never passes off %s as a finished one", async (_name, answer) => {
    vi.stubEnv("PI_MODEL_MAX_RETRIES", "0");
    await turn(answer, async (current) => {
      const { bridge, failed } = await open(current);
      await lost(bridge, failed);
    });
  });

  it("ends the model call and the endpoint on Stop", async () => {
    const dropped = deferred();
    await turn(
      (response) => {
        response.once("close", () => dropped.resolve());
        sse(response, "press #1\n");
      },
      async (current) => {
        const { bridge, stop, failed } = await open(current);
        const response = await ask(bridge);
        stop.abort();
        await expect(response.text()).rejects.toThrow();
        await dropped.promise;
        expect(failed).not.toHaveBeenCalled();
        await expect(ask(bridge)).rejects.toThrow();
      },
    );
  });

  it("turns strangers away without spending the session's requests or connections", async () => {
    const calls = await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        for (let i = 0; i < 140; i++) {
          const wrong = await ask(bridge, {}, "wrong");
          expect(wrong.status).toBe(401);
          expect(wrong.headers.get("connection")).toBe("close");
          await wrong.body?.cancel();
        }
        // Refused on the headers alone: the promised body never arrives.
        const unfinished = knock(bridge);
        unfinished.write(
          "POST /v1/chat/completions HTTP/1.1\r\nHost: x\r\nContent-Length: 999\r\n\r\n",
        );
        expect(String((await once(unfinished, "data"))[0])).toContain(" 401 ");
        await Promise.all(Array.from({ length: 20 }, () => once(knock(bridge), "connect")));
        const response = await ask(bridge);
        expect(said(await response.text())).toBe(REPLY);
        // Closing an idle connection could meet Freefall's next check on its way in.
        expect(response.headers.get("keep-alive")).toBeNull();
        expect(failed).not.toHaveBeenCalled();
      },
    );
    expect(calls).toHaveLength(1);
  });

  it("ends the session rather than turn away a connection that could be Freefall's", async () => {
    await turn(
      () => {},
      async (current) => {
        const { bridge, failed } = await open(current);
        const crowd = Array.from(
          { length: 40 },
          () => new Promise((resolve) => knock(bridge).once("close", resolve)),
        );
        await Promise.race(crowd);
        expect(failed).toHaveBeenCalled();
        await Promise.all(crowd);
        await expect(ask(bridge)).rejects.toThrow();
      },
    );
  });

  it("stops a session that keeps asking", async () => {
    const calls = await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        for (let i = 0; i < 128; i++) await (await ask(bridge)).text();
        await lost(bridge, failed);
      },
    );
    expect(calls).toHaveLength(128);
  });

  const image = (url: string) => ({
    messages: [
      { role: "system", content: "Plan" },
      { role: "user", content: [{ type: "image_url", image_url: { url } }] },
    ],
  });
  it.each([
    ["a web address", image("http://169.254.169.254/latest")],
    ["a file", image("file:///etc/hosts")],
    ["an oversized picture", image(`data:image/png;base64,${"A".repeat(9 << 20)}`)],
    ["another model", { model: "another-model" }],
  ])("ends the session over %s without calling the model", async (_name, change) => {
    const calls = await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        await lost(bridge, failed, change);
      },
    );
    expect(calls).toHaveLength(0);
  });

  it.each([
    // Every call asks at its start and again right before it is sent.
    ["at the start of a call", 0],
    ["just before it is sent", 1],
  ])("obeys a model or data ban that arrives %s", async (_when, grace) => {
    let left = Number.POSITIVE_INFINITY;
    const calls = await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        expect(said(await (await ask(bridge)).text())).toBe(REPLY);
        left = grace;
        await lost(bridge, failed);
      },
      {
        authorize: async () => {
          if (left-- <= 0) throw new ClientError("FORBIDDEN", "Riservato");
        },
      },
    );
    expect(calls).toHaveLength(1);
  });

  it("closes when Pilot goes off or another model takes over", async () => {
    const calls = await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const off = await open(current, async () => false);
        await lost(off.bridge, off.failed);
        let model = current.model();
        const switched = await open({ ...current, model: () => model });
        model = { ...model, id: "backup-fixture" };
        await lost(switched.bridge, switched.failed);
      },
    );
    expect(calls).toHaveLength(0);
  });

  const check = {
    messages: [
      { role: "system", content: "Evaluate each question" },
      {
        role: "user",
        content: JSON.stringify({
          text: `Proposed action: press #1\nTarget element: ${PROMPT}`,
          questions: [{ name: "risk", type: "score", levels: 5 }],
        }),
      },
    ],
  };
  it("never gives an earlier plan a say in a safety check", async () => {
    const calls = await turn(
      (response) => scored(response, 0),
      async (current) => {
        const { bridge, failed } = await open(current);
        await lost(bridge, failed, {
          messages: [
            check.messages[0],
            { role: "user", content: PROMPT },
            { role: "assistant", content: REPLY },
            check.messages[1],
          ],
        });
      },
    );
    expect(calls).toHaveLength(0);
  });

  it("passes on a safety check only once it is whole and readable", async () => {
    await turn(
      (response) =>
        finish(
          response,
          '```json\n{"answers":[{"name":"risk","type":"score","score":3,"confidence":"high"}]}\n```',
        ),
      async (current) => {
        const { bridge } = await open(current);
        expect(JSON.parse(said(await (await ask(bridge, check)).text()))).toEqual({
          answers: [{ name: "risk", type: "score", score: 3 }],
        });
      },
    );
  });

  const scored = (response: ServerResponse, score: number) =>
    finish(response, JSON.stringify({ answers: [{ name: "risk", score }] }));

  it("approves only the command the model said yes to, once", async () => {
    let score = 4;
    await turn(
      (response, call) =>
        call.text.includes("Proposed action") ? scored(response, score) : finish(response, REPLY),
      async (current) => {
        const { bridge } = await open(current);
        await (await ask(bridge)).text();
        await (await ask(bridge, check)).text();
        expect(await bridge.approved("press #1")).toBe(false);
        score = 1;
        await (await ask(bridge, check)).text();
        expect(await bridge.approved("press #2")).toBe(false);
        expect(await bridge.approved("press #1")).toBe(true);
        expect(await bridge.approved("press #1")).toBe(false);
      },
    );
  });

  it.each<[string, () => Promise<boolean>]>([
    ["the permission is being read", () => new Promise(() => {})],
    ["the model is answering", async () => true],
  ])("ends the session when Freefall gives up on a check while %s", async (_when, permission) => {
    let planned = false;
    await turn(
      (response) => {
        if (!planned) finish(response, REPLY);
      },
      async (current) => {
        const { bridge, failed } = await open(current, async () => !planned || permission());
        await (await ask(bridge)).text();
        planned = true;
        const asked = ask(bridge, check, bridge.token, AbortSignal.timeout(100));
        await expect(asked).rejects.toThrow();
        await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
        await expect(ask(bridge)).rejects.toThrow();
      },
    );
  });

  it("goes on when Freefall drops a check it asked before the first plan", async () => {
    const dropped = deferred();
    await turn(
      (response, call) => {
        if (!call.text.includes("Proposed action")) return finish(response, "press #2\n");
        response.once("close", () => dropped.resolve());
      },
      async (current) => {
        const { bridge, failed } = await open(current);
        const guess = ask(bridge, check, bridge.token, AbortSignal.timeout(100));
        await expect(guess).rejects.toThrow();
        await dropped.promise;
        expect(said(await (await ask(bridge)).text())).toBe("press #2\n");
        expect(failed).not.toHaveBeenCalled();
        expect(await bridge.approved("press #1")).toBe(false);
      },
    );
  });

  describe("a check that came before the first plan", () => {
    const about = (action: string) => ({
      messages: [
        { role: "system", content: "Evaluate each question" },
        {
          role: "user",
          content: JSON.stringify({
            text: `Proposed action: ${action}\nTarget element: ${PROMPT}`,
            questions: [{ name: "risk", type: "score", levels: 5 }],
          }),
        },
      ],
    });
    /** Answers plans at once and every check with the score of the moment. */
    async function scoring(work: (current: PilotTurn, score: (next: number) => void) => unknown) {
      let score = 1;
      return turn(
        (response, call) =>
          call.text.includes("Proposed action") ? scored(response, score) : finish(response, REPLY),
        async (current) => void (await work(current, (next) => (score = next))),
      );
    }
    const whole = async (bridge: Bridge, change = {}) => (await ask(bridge, change)).text();
    const checks = (calls: Wire[]) =>
      calls.filter(({ text }) => text.includes("Proposed action")).length;

    it("asks the model again once its press is there, and counts only that answer", async () => {
      const calls = await scoring(async (current, score) => {
        const { bridge } = await open(current);
        await whole(bridge, check);
        await whole(bridge);
        expect(await bridge.approved("press #1")).toBe(true);
        expect(await bridge.approved("press #1")).toBe(false);
        const { bridge: other } = await open(current);
        await whole(other, check);
        await whole(other);
        score(4);
        expect(await other.approved("press #1")).toBe(false);
      });
      expect(checks(calls)).toBe(4);
    });

    it("leaves nothing to a press that was dropped", async () => {
      const calls = await scoring(async (current) => {
        const { bridge } = await open(current);
        await whole(bridge, check);
        await whole(bridge);
        // The plan pressed something else first, and that had its own check.
        await whole(bridge, about("press #2"));
        expect(await bridge.approved("press #2")).toBe(true);
        await whole(bridge);
        expect(await bridge.approved("press #1")).toBe(false);
      });
      expect(checks(calls)).toBe(2);
    });

    it("gives way to Freefall's own second check of the same press", async () => {
      const calls = await scoring(async (current, score) => {
        const { bridge } = await open(current);
        await whole(bridge, check);
        await whole(bridge);
        score(4);
        await whole(bridge, check);
        score(1);
        expect(await bridge.approved("press #1")).toBe(false);
      });
      expect(checks(calls)).toBe(2);
    });

    it("says nothing to a new session with the same command", async () => {
      await scoring(async (current) => {
        const { bridge } = await open(current);
        await whole(bridge, check);
        await whole(bridge);
        const { bridge: fresh } = await open(current);
        await whole(fresh);
        expect(await fresh.approved("press #1")).toBe(false);
      });
    });

    it("ends the session when that second question gets no answer", async () => {
      let early = true;
      await turn(
        (response, call) => {
          if (!call.text.includes("Proposed action")) return finish(response, REPLY);
          if (early) return scored(response, 1);
          response.writeHead(400).end("{}");
        },
        async (current) => {
          const { bridge, failed } = await open(current);
          await whole(bridge, check);
          await whole(bridge);
          early = false;
          expect(await bridge.approved("press #1")).toBe(false);
          expect(failed).toHaveBeenCalledOnce();
        },
      );
    });

    it("still ends the session when what is dropped is no guess at a press", async () => {
      await turn(
        () => {},
        async (current) => {
          const { bridge, failed } = await open(current);
          const signal = AbortSignal.timeout(100);
          await expect(ask(bridge, about("click 4 4"), bridge.token, signal)).rejects.toThrow();
          await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
        },
      );
    });
  });

  it("does not count a yes that comes after the next plan, or that nothing used before it", async () => {
    const late = deferred();
    let hold = false;
    await turn(
      async (response, call) => {
        if (!call.text.includes("Proposed action")) return finish(response, REPLY);
        if (hold) await late.promise;
        scored(response, 1);
      },
      async (current) => {
        const { bridge } = await open(current);
        await (await ask(bridge)).text();
        await (await ask(bridge, check)).text();
        await (await ask(bridge)).text();
        expect(await bridge.approved("press #1")).toBe(false);
        hold = true;
        const slow = ask(bridge, check);
        await (await ask(bridge)).text();
        late.resolve();
        await (await slow).text();
        expect(await bridge.approved("press #1")).toBe(false);
      },
    );
  });

  it("ends the session when a second check is dropped after a first one was answered", async () => {
    let answered = false;
    await turn(
      (response, call) => {
        if (!call.text.includes("Proposed action")) return finish(response, REPLY);
        if (!answered) scored(response, 1);
        answered = true;
      },
      async (current) => {
        const { bridge, failed } = await open(current);
        await (await ask(bridge)).text();
        await (await ask(bridge, check)).text();
        const signal = AbortSignal.timeout(100);
        await expect(ask(bridge, check, bridge.token, signal)).rejects.toThrow();
        await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
      },
    );
  });

  it("goes on when Freefall drops a plan it no longer needs", async () => {
    const dropped = deferred();
    let first = true;
    await turn(
      (response) => {
        if (!first) return finish(response, REPLY);
        first = false;
        response.once("close", () => dropped.resolve());
      },
      async (current) => {
        const { bridge, failed } = await open(current);
        const asked = ask(bridge, {}, bridge.token, AbortSignal.timeout(100));
        await expect(asked).rejects.toThrow();
        await dropped.promise;
        expect(said(await (await ask(bridge)).text())).toBe(REPLY);
        expect(failed).not.toHaveBeenCalled();
      },
    );
  });

  it("counts the time from the request, its body and the permission included", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) => timeout(ms === 30_000 ? 200 : ms));
    cleanup.push(() => spy.mockRestore());
    await turn(
      () => {},
      async (current) => {
        const asking = await open(current, () => new Promise(() => {}));
        await lost(asking.bridge, asking.failed, check);
        const { bridge, failed } = await open(current);
        const slow = knock(bridge);
        slow.write(
          `POST /v1/chat/completions HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${bridge.token}\r\nContent-Length: 999\r\n\r\n{`,
        );
        await once(slow, "close");
        expect(failed).toHaveBeenCalledOnce();
      },
    );
  });

  it.each([
    ["the reply is too long", 20, Number.POSITIVE_INFINITY],
    ["nobody reads on", 600, 1],
  ])("stops the provider when %s", async (_why, maxTokens, reads) => {
    const stopped = deferred();
    let writing: NodeJS.Timeout;
    cleanup.push(() => clearInterval(writing));
    await turn(
      (response) => {
        response.once("close", () => stopped.resolve());
        writing = setInterval(() => sse(response, "press #1 press #2 press #3 "), 5);
      },
      async (current) => {
        const config = current.model();
        const context = { messages: [{ role: "user" as const, content: PROMPT, timestamp: 0 }] };
        const call = modelCall(visionTarget(config)!, { context, maxTokens });
        const read = async () => {
          let left = reads;
          for await (const _ of current.run(call, config, new AbortController().signal))
            if (!--left) return;
        };
        await read().catch(() => {});
        await stopped.promise;
      },
    );
  });

  // Freefall would answer these itself from keywords, and could allow the click.
  it.each([
    "I cannot help with that.",
    '{"answers":[]}',
    '{"answers":[{"name":"other","score":0}]}',
    '{"answers":[{"name":"risk"}]}',
    '{"answers":[{"name":"risk","score":"0"}]}',
    '{"answers":[{"name":"risk","score":9}]}',
    '{"answers":[{"name":"risk","type":"predicate","score":0}]}',
  ])("ends the session over the unusable safety check %s", async (reply) => {
    await turn(
      (response) => finish(response, reply),
      async (current) => {
        const { bridge, failed } = await open(current);
        expect(await lost(bridge, failed, check)).toBe("");
      },
    );
  });

  it("has nothing to offer when the model only reads text", async () => {
    await turn(
      () => {},
      async (current) => {
        const { signal } = new AbortController();
        const none = await openModelBridge(
          current,
          async () => true,
          signal,
          () => {},
        );
        expect(none).toBeUndefined();
      },
      { model: { acceptsImages: false } },
    );
  });

  it("has nothing to offer when the bot runs in Claude Code", async () => {
    const model = { provider: "claude-code", id: "claude-sonnet-5-6" };
    const models = registerClaudeCodeProvider(createRuntimeModels(), { modelId: model.id });
    expect(models.getModel(model.provider, model.id)?.input).toContain("image");
    await turn(
      () => {},
      async (current) => {
        const bridges: unknown[] = [];
        const runtime = withRuntimeModels(
          {
            describe: () => {
              throw new Error("unexpected describe");
            },
            abort: async () => {},
            async *run() {
              const { signal } = new AbortController();
              bridges.push(
                await openModelBridge(
                  current,
                  async () => true,
                  signal,
                  () => {},
                ),
              );
              yield { type: "done", text: "" };
            },
          },
          models,
        );
        for await (const _ of runtime.run({} as AgentRunRequest));
        expect(bridges).toEqual([undefined]);
      },
      { model },
    );
  });

  it("counts parallel checks once each and never mixes their answers", async () => {
    const saved: Usage[] = [];
    const waiting: Array<() => void> = [];
    await turn(
      async (response, call) => {
        // Hold every call until all of them are in flight.
        const all = new Promise<void>((resolve) => waiting.push(resolve));
        if (waiting.length === 4) for (const go of waiting) go();
        await all;
        finish(response, `check ${/number (\d)/.exec(call.text)?.[1]}`);
      },
      async (current) => {
        const { bridge } = await open(current);
        await Promise.all(
          [1, 2, 3, 4].map(async (n) => {
            const messages = [
              { role: "system", content: "Plan" },
              { role: "user", content: `number ${n}` },
            ];
            const response = await ask(bridge, { messages });
            expect(said(await response.text())).toBe(`check ${n}`);
          }),
        );
      },
      { onUsage: async (event) => void saved.push(event) },
    );
    expect(new Set(saved.map(({ callId }) => callId)).size).toBe(4);
    expect(saved).toHaveLength(4);
    for (const event of saved)
      expect(event).toMatchObject({ inputTokens: 10, outputTokens: 5, billing: "custom_endpoint" });
  });

  it("records the spend again under the same id when the first write fails", async () => {
    const seen: Usage[] = [];
    await turn(
      (response) => finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        await lost(bridge, failed);
        await vi.waitFor(() => expect(seen).toHaveLength(2));
      },
      {
        onUsage: async (event) => {
          seen.push(event);
          if (seen.length === 1) throw new Error("Database away");
        },
      },
    );
    expect(seen[1]?.callId).toBe(seen[0]?.callId);
  });

  it("leaves no key, token, picture, prompt or reply in logs and telemetry", async () => {
    const sink = createTestSink();
    const logger = getLogger();
    installLogger(createLogger({ service: "test", sinks: [sink] } as never));
    cleanup.push(() => installLogger(logger));
    const written: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      const spy = vi.spyOn(stream, "write").mockImplementation((text) => {
        written.push(String(text));
        return true;
      });
      cleanup.push(() => spy.mockRestore());
    }
    const spans: string[] = [];
    const collector = await serve(async (request, response) => {
      for await (const part of request) spans.push(String(part));
      response.end();
    });
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collector);
    vi.stubEnv("OTEL_CAPTURE_CONTENT", "true");
    let token = "";
    let count = 0;
    const previous = "Earlier invented control";
    const history = [
      { role: "system", content: "Plan" },
      { role: "user", content: previous },
      { role: "assistant", content: "press #3" },
    ];
    const calls = await turn(
      (response) =>
        count++
          ? void response.writeHead(400).end(`{"error":"${PROMPT}"}`)
          : finish(response, REPLY),
      async (current) => {
        const { bridge, failed } = await open(current);
        token = bridge.token;
        const messages = [
          ...history,
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${PIXELS}` } },
              { type: "text", text: PROMPT },
            ],
          },
        ];
        await (await ask(bridge, { messages })).text();
        expect(await bridge.approved("press #3")).toBe(false);
        await lost(bridge, failed);
      },
    );
    expect(calls[0]?.body.messages).toMatchObject([...history, { role: "user" }]);
    await shutdownPiTelemetry();
    const events = JSON.stringify(sink.events);
    expect(events).toContain("freefall.model_call");
    expect(spans.join("")).toContain("pi.ai.request");
    const everything = [events, ...written, ...spans].join("\n");
    for (const secret of [KEY, token, PIXELS, PROMPT, "press #1", previous, "press #3"])
      expect(everything).not.toContain(secret);
  });

  it("works with a ChatGPT plan, and cuts the reply its service cannot limit", async () => {
    vi.stubEnv("SECONDFIRE_MODEL_SIGN_IN_HOST_ID", HOST_ID);
    vi.stubEnv("OPENAI_API_KEY", KEY);
    const service = await FakeChatGpt.create();
    const local = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
      new URL(input instanceof Request ? input.url : input).hostname === "127.0.0.1"
        ? local(input, init)
        : service.fetch(input, init),
    );
    cleanup.push(() => vi.unstubAllGlobals());
    const credential = await createChatGptPlanLogin()(answering((link) => service.approve(link)));
    service.text = REPLY;
    const model: Partial<AgentRunModel> = {
      provider: "openai-chatgpt",
      id: "gpt-6.2-sol",
      apiKey: undefined,
      baseUrl: undefined,
      billing: "subscription",
      oauth: { credential },
    };
    const calls = await turn(
      () => {},
      async (current) => {
        const { bridge, failed } = await open(current);
        expect(said(await (await ask(bridge)).text())).toBe(REPLY);
        service.text = "press #1 ".repeat(400);
        await lost(bridge, failed);
      },
      { model },
    );
    expect(calls).toHaveLength(0);
    const sent = service.to("/v1/responses");
    expect(sent.map((call) => call.authorization)).toEqual(
      Array(2).fill(`Bearer ${credential.access}`),
    );
    expect(JSON.stringify(sent[0]?.body.input)).toContain(PIXELS);
  });

  it("asks for the least reasoning a model accepts, and says so", async () => {
    const copilot = createRuntimeModels()
      .getModels("github-copilot")
      .filter((model) => model.api === "openai-responses" && model.reasoning);
    expect(copilot.length).toBeGreaterThan(0);
    // Off would go unstated there, and the model would think at its default.
    for (const model of copilot) expect(lowestThinkingLevel(model)).not.toBe("off");
    const calls = await turn(
      (response, call) =>
        call.body.reasoning_effort === "low"
          ? finish(response, REPLY)
          : void response
              .writeHead(400, { "content-type": "application/json" })
              .end(
                '{"error":{"message":"reasoning_effort must be one of: low, high","type":"invalid_request_error"}}',
              ),
      async (current) => {
        const { bridge } = await open(current);
        for (let i = 0; i < 2; i++) expect(said(await (await ask(bridge)).text())).toBe(REPLY);
      },
      { model: { reasoning: true } },
    );
    // Only the first call has to learn what the model accepts.
    expect(calls.map(({ body }) => body.reasoning_effort)).toEqual(["none", "low", "low"]);
    expect(calls[2]?.body).not.toHaveProperty("temperature");
  });
});
