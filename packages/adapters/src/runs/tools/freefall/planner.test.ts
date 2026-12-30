import { once } from "node:events";
import { rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunModel } from "@secondfire/adapter-kit";
import { createStreamingRedactor } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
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
/** When the bridge asks for permission, and when a plan reaches the model. */
type Hooks = {
  permission?: () => Promise<void>;
  planned?: () => void | Promise<void>;
  plan?: () => string;
  budget?: number;
};
type Lent = NonNullable<Awaited<ReturnType<typeof import("./planner.js").freefallModel>>>;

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

async function serve(handle: (request: IncomingMessage, response: ServerResponse) => unknown) {
  const server = createServer(handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

const bodyOf = async (request: IncomingMessage) => {
  let text = "";
  for await (const part of request) text += part;
  return text;
};
const isCheck = (body: string) => body.includes("Evaluate each question");

/** A keyless local server, and the model Freefall gets while that server drives the bot's turn. */
async function local(
  check: Check,
  work: (lent: Lent, signal: AbortSignal, failed: () => boolean) => Promise<void>,
  {
    permission = async () => {},
    planned = () => {},
    plan = () => "press #1\npress #2\n",
    budget,
  }: Hooks = {},
) {
  const calls: string[] = [];
  const port = await serve(async (request, response) => {
    const text = await bodyOf(request);
    calls.push(text);
    if (!isCheck(text)) {
      await planned();
      return reply(response, plan());
    }
    await check(response, text);
  });
  const direct = `http://127.0.0.1:${port}/v1`;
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
  const { guardedPilotRuntime } = await import("@secondfire/secondfire/runtime");
  const { freefallModel } = await import("./planner.js");
  const { aiRecipient } = await import("../../../models/ai-consent.js");
  const accepted = aiRecipient({ provider: LOCAL.provider, use: "model" })?.key;
  const secrets: string[] = [];
  const ctx = {
    run,
    secrets,
    state: { reply: { pendingProgress: "", redactor: createStreamingRedactor(secrets) } },
    deps: {
      prisma: {
        $queryRaw: async () => {
          await permission();
          return [{ activation: `on-1 ${accepted}`, created_at: new Date(0) }];
        },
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
        const lent = await freefallModel(ctx, done.signal, () => done.abort(), budget);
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
  /**
   * Plays Secondfire's side of a session and counts the clicks Freefall asks for. `around` can come
   * between Freefall and the bridge.
   */
  async function clicks(
    check: Check,
    around: (lent: Lent, signal: AbortSignal) => Promise<Lent> = async (lent) => lent,
    hooks?: Hooks,
  ) {
    let count = 0;
    let ended = false;
    let finished = false;
    const { calls } = await local(
      check,
      async (lent, signal, failed) => {
        const { planner } = await import("./planner.js");
        const task = `Open ${LABELS.join(", then ")}`;
        const config = { ...(await around(lent, signal)), order: [1, 2], labels: LABELS, task };
        const session = planner(signal, config, engine);
        try {
          for await (const line of session.lines) {
            const { status } = JSON.parse(line);
            finished = status === "finished";
            if (status === "capture") session.send({ frames: LABELS.map(() => JPEG) });
            else if (status === "press") {
              count++;
              session.send({ verified: true });
            } else break;
          }
        } finally {
          ended = failed();
          session.close();
        }
      },
      hooks,
    );
    // Without a planned click, no click would prove nothing.
    expect(calls.some((text) => !isCheck(text))).toBe(true);
    return { count, ended, finished, checks: calls.filter(isCheck).length };
  }
  const risky: Check = (response, body) => answer(response, body, 4);

  it("clicks what a finished check allows", async () => {
    const session = await clicks((response, body) => answer(response, body, 0));
    expect(session).toMatchObject({ count: 2, ended: false, finished: true });
  });

  it.each<[string, Check]>([
    ["says no", risky],
    ["fails", (response) => void response.writeHead(400).end("{}")],
    ["cannot be read", (response) => reply(response, "I cannot help with that.")],
    // Later than Freefall's original limit, past which it would decide from keywords.
    ["is slow and says no", (response, body) => sleep(3000).then(() => risky(response, body))],
  ])("never clicks when a safety check %s", async (_name, check) => {
    const { count, checks } = await clicks(check);
    expect(checks).toBeGreaterThan(0);
    expect(count).toBe(0);
  });

  it("never clicks while another program crowds the bridge", async () => {
    const plan = deferred();
    const crowd = async (port: number, signal: AbortSignal) => {
      await plan.promise;
      while (!signal.aborted) {
        for (let i = 0; i < 100; i++)
          connect(port, "127.0.0.1")
            .on("error", () => {})
            .resume();
        await sleep(1);
      }
    };
    const session = await clicks(
      risky,
      async (lent, signal) => {
        void crowd(Number(new URL(lent.endpoint).port), signal);
        return lent;
      },
      { planned: plan.resolve },
    );
    expect(session).toMatchObject({ count: 0, ended: true });
  });

  it("never clicks on a check that never reached the bridge", async () => {
    let lost = 0;
    const session = await clicks(risky, async (lent) => {
      const port = await serve(async (request, response) => {
        const body = await bodyOf(request);
        if (isCheck(body)) {
          lost++;
          return void request.socket.destroy();
        }
        const { authorization = "" } = request.headers;
        const answered = await fetch(`${lent.endpoint}/chat/completions`, {
          method: "POST",
          headers: { authorization },
          body,
        });
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.end(await answered.text());
      });
      return { ...lent, endpoint: `http://127.0.0.1:${port}/v1` };
    });
    expect(lost).toBeGreaterThan(0);
    expect(session).toMatchObject({ count: 0, checks: 0 });
  });

  it("never clicks when the permission for a check is slow to read", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => timeout(ms === 30_000 ? 500 : ms));
    let reads = 0;
    // The session, its opening and its plan are read at once, the checks never.
    const session = await clicks(risky, undefined, {
      permission: () => (++reads > 3 ? new Promise(() => {}) : Promise.resolve()),
    });
    expect(session).toMatchObject({ count: 0, ended: true, checks: 0 });
  });
});

describe("the lines of a Pilot job", () => {
  /** Plays a worker that says these lines, whatever it was told. */
  async function passed(lines: unknown[], yes: string[]) {
    const worker = await mkdtemp(join(tmpdir(), "pilot-lines-"));
    cleanup.push(() => rmSync(worker, { recursive: true, force: true }));
    await mkdir(join(worker, "python/bin"), { recursive: true });
    await writeFile(
      join(worker, "lines"),
      lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
    );
    const program = `#!/bin/sh\nread -r _\ncat '${worker}/lines'\n`;
    await writeFile(join(worker, "python/bin/python3.13"), program, { mode: 0o755 });
    const { planner } = await import("./planner.js");
    const config = {
      endpoint: "",
      model: "",
      token: "",
      task: "",
      pilot: true,
      seconds: 5,
    } as const;
    const approved = (action: string) => yes.splice(yes.indexOf(action) >>> 0, 1).length > 0;
    const session = planner(new AbortController().signal, { ...config, approved }, worker);
    const got: string[] = [];
    for await (const line of session.lines) got.push(JSON.parse(line).line);
    session.close();
    return got;
  }
  const gesture = (line: string, ...gestures: unknown[]) => ({ status: "gesture", line, gestures });
  const click = { kind: "click", x: 40, y: 20 };

  it("needs the model's yes for each press or text, and for that very one", async () => {
    const press = gesture("click 40 20 left", click);
    const write = gesture('type #1 "Ciao"', click, { kind: "type", text: "Ciao" });
    expect(await passed([press, write], ["click 40 20", 'type #1 "Ciao"'])).toHaveLength(2);
    expect(await passed([press, press], ["click 40 20"])).toHaveLength(1);
    expect(await passed([write], ["click 40 20"])).toEqual([]);
    const enter = gesture("press enter", { kind: "press", key: "enter" });
    expect(await passed([enter], [])).toEqual([]);
  });

  it("needs none to move around, nor for what goes to the person", async () => {
    const lines = [
      gesture("scroll 40 20 down 3", { kind: "scroll", x: 40, y: 20, dx: 0, dy: 300 }),
      gesture("press tab", { kind: "press", key: "tab" }),
      gesture("focus #1", click),
      { ...gesture("click 40 20 left", click), status: "ask" },
    ];
    expect(await passed(lines, [])).toHaveLength(4);
  });
});

describe.skipIf(!engine)("a Pilot job of the packaged Freefall on a keyless local model", () => {
  const scoring =
    (score: number): Check =>
    (response, body) =>
      body.includes("step_done")
        ? reply(response, JSON.stringify({ answers: [{ name: "step_done", probability: 1 }] }))
        : answer(response, body, score);
  const SECONDS = 20;
  type Noted = { note?: (event: string) => void };
  async function job(
    check: Check,
    plans: string[],
    { budget, planned, note = () => {} }: Pick<Hooks, "budget" | "planned"> & Noted = {},
  ) {
    const said: Array<{ status: string; line?: string }> = [];
    let ended = false;
    await local(
      check,
      async (lent, signal, failed) => {
        const { planner } = await import("./planner.js");
        const config = { ...lent, pilot: true, seconds: SECONDS, task: "Apri la scheda" } as const;
        const session = planner(signal, config, engine);
        let revision = 0;
        const view = () => ({
          view: {
            frame: JPEG,
            revision: `page-${++revision}`,
            width: 8,
            height: 8,
            site: "shop.example",
            elements: [{ n: 1, role: "AXButton", title: "Apri", x: 0, y: 0, w: 8, h: 8 }],
          },
        });
        for await (const line of session.lines) {
          const packet = JSON.parse(line);
          said.push(packet);
          note(packet.status);
          if (packet.status === "capture") session.send(view());
          else if (packet.status === "gesture") session.send({ verified: true });
          else break;
        }
        ended = failed();
        note(ended ? "stopped by the bridge" : "over");
        session.close();
      },
      { plan: () => plans.shift() ?? 'done "Fatto"\n', planned, budget },
    );
    return {
      said: said.map(({ status }) => status).filter((status) => status !== "capture"),
      ended,
    };
  }

  it("does what the check allows and stops for the person at what it does not", async () => {
    const yes = await job(scoring(0), ["click 4 4\n"]);
    expect(yes.said).toEqual(["gesture", "finished"]);
    const no = await job(scoring(4), ["click 4 4\n"]);
    expect(no.said).toEqual(["ask"]);
  });

  it("goes on when the plan starts elsewhere than Freefall guessed", async () => {
    // "Apri" is in the request, so Freefall asks about that button before the plan, then drops it.
    const [guessed, dropped] = [deferred(), deferred()];
    const started = performance.now();
    const events: string[] = [];
    const note = (event: string) =>
      events.push(`${Math.round(performance.now() - started)} ms ${event}`);
    const check: Check = async (response, body) => {
      if (body.includes("Proposed action: press #1")) {
        note("guess asked");
        response.once("close", () => {
          note("guess dropped");
          dropped.resolve();
        });
        return guessed.resolve();
      }
      note("check asked");
      await scoring(0)(response, body);
    };
    // Asked at the same moment as the first plan, and dropped once its first line is something else.
    const turns = [guessed, dropped];
    const planned = async () => {
      note("plan asked");
      await turns.shift()?.promise;
    };
    const { said, ended } = await job(check, ["click 4 4\n"], { planned, note });
    const order = `${events.join(", ")}. The session may last ${SECONDS} s`;
    expect({ said, ended }, order).toEqual({ said: ["gesture", "finished"], ended: false });
    expect(events.join(), order).toMatch(/guess asked.*guess dropped/);
  });

  it("asks the model once more when the plan is what Freefall guessed", async () => {
    let asked = 0;
    const check = (scores: number[]): Check => {
      asked = 0;
      return (response, body) =>
        body.includes("Proposed action: press #1")
          ? answer(response, body, scores[asked++]!)
          : scoring(0)(response, body);
    };
    expect((await job(check([0, 0]), ["press #1\n"])).said).toEqual(["gesture", "finished"]);
    expect(asked).toBe(2);
    // The first yes alone lets nothing through.
    expect((await job(check([0, 4]), ["press #1\n"])).said).toEqual([]);
  });

  it("ends when the job has used its calls", async () => {
    const session = await job(scoring(0), ["click 4 4\n"], { budget: 1 });
    expect(session).toEqual({ said: [], ended: true });
  });
});
