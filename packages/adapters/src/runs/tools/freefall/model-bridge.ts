import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { Api, Context, Model } from "@earendil-works/pi-ai";
import { ClientError, deadlineSignal, withAbort } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import type { PilotTurn } from "@secondfire/secondfire/runtime";
import * as z from "zod";
import { sameModelTarget } from "../../../runtime/pi/pi-runtime-models.js";
import { modelCall, visionTarget } from "./model-call.js";
import { safetyAnswers, safetyCheck } from "./model-check.js";

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_REQUESTS = 128;
const MAX_PARALLEL = 16;
// From a request's arrival to its whole answer. Shorter than Freefall waits for a safety check
// (risk_timeout_s in continuous.py): past its own limit it would answer the check by itself.
const CALL_MS = 30_000;
const MAX_STRANGERS = 32;

const ImageUrl = z.string().regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/);
const System = z.object({ role: z.literal("system"), content: z.string() });
const Current = z.object({
  role: z.literal("user"),
  content: z.union([
    z.string(),
    z.array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("text"), text: z.string() }),
        // Only inline pixels: a link would make the provider or this worker fetch it.
        z.object({ type: z.literal("image_url"), image_url: z.object({ url: ImageUrl }) }),
      ]),
    ),
  ]),
});
// For a compact accessibility update Freefall includes one earlier text exchange.
const Previous = z.object({ role: z.literal("user"), content: z.string() });
const Plan = z.object({ role: z.literal("assistant"), content: z.string() });
const ChatRequest = z.object({
  model: z.string(),
  stream: z.literal(true),
  max_tokens: z.number().int().min(1).max(4096),
  temperature: z.number().min(0).max(2).optional(),
  messages: z.union([z.tuple([System, Current]), z.tuple([System, Previous, Plan, Current])]),
});

function callInput(request: z.infer<typeof ChatRequest>, model: Model<Api>) {
  const { messages } = request;
  const system = messages[0];
  const user = messages.length === 4 ? messages[3] : messages[1];
  const parts =
    typeof user.content === "string"
      ? [{ type: "text" as const, text: user.content }]
      : user.content.map((part) => {
          if (part.type === "text") return part;
          const [head, data] = part.image_url.url.split(",") as [string, string];
          return { type: "image" as const, data, mimeType: head.slice(5, -";base64".length) };
        });
  const timestamp = Date.now();
  const context: Context = {
    systemPrompt: system.content,
    messages: [{ role: "user", content: parts, timestamp }],
  };
  const text = parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  const check = safetyCheck(text);
  if (messages.length === 4) {
    if (check) throw new Error("Unexpected history on a safety check");
    context.messages.unshift(
      { ...messages[1], timestamp },
      {
        role: "assistant",
        content: [{ type: "text", text: messages[2].content }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        stopReason: "stop",
        timestamp,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      },
    );
  }
  return {
    check,
    call: { context, maxTokens: request.max_tokens, temperature: request.temperature },
  };
}

type Input = ReturnType<typeof callInput>;

async function readBody(request: IncomingMessage): Promise<string | undefined> {
  if (Number(request.headers["content-length"] ?? 0) > MAX_BODY_BYTES) return;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parsed(body: string) {
  try {
    return ChatRequest.safeParse(JSON.parse(body)).data;
  } catch {
    // Never the parse error: it quotes the body.
    return;
  }
}

const packet = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const chunk = (content: string, finish: "stop" | null = null) =>
  packet({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] });

/**
 * Lends the model driving this turn to one Freefall session as a loopback OpenAI-compatible
 * endpoint. Freefall sees an address and a token that die with `signal`, never a key or a login.
 * `allowed` is asked again before every call. Undefined when the model cannot see images.
 *
 * Any call that ends without a whole answer, and any connection turned away unheard, runs `fail`
 * first, which must stop the session: Freefall answers a safety check that failed by itself and may
 * still click. `approved` is the last word on a click: each needs a yes the model gave to it here,
 * so a check that never arrived allows nothing. `budget` is how many calls the session may make.
 */
export async function openModelBridge(
  turn: PilotTurn,
  allowed: () => Promise<boolean>,
  signal: AbortSignal,
  fail: () => void,
  budget = MAX_REQUESTS,
) {
  const config = turn.model();
  const target = visionTarget(config);
  if (!target) return;
  signal.throwIfAborted();
  const model = target.model.id;
  const token = randomBytes(32).toString("base64url");
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = digest(`Bearer ${token}`);
  // HTTP callbacks lose the turn's scopes: chat rule, tenant, logs and telemetry.
  const inTurn = AsyncLocalStorage.snapshot();
  const strangers = new Set<Socket>();
  // Each plan starts anew: a yes to a line of an earlier one, or one that comes late, is no yes.
  let approvals: string[] = [];
  let plans = 0;
  // Before the first planned line Freefall may ask about the press it expects, and drops that when
  // the plan says something else. Nothing tells which it did, so only the question is kept: when
  // that press comes with no other yes, the model is asked again.
  let planned = false;
  let early: Input | undefined;
  let requests = 0;
  let active = 0;

  // A backup or computer model took over: only a new session may use it.
  const mayAsk = async () => sameModelTarget(turn.model(), config) && (await allowed());

  const reply = async (
    { check, call }: Input,
    response: ServerResponse,
    until: AbortSignal,
    /** The plan a yes counts for. None for a check that came before the first. */
    plan?: number,
  ) => {
    const send = (text: string) => {
      if (!response.headersSent)
        response.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
        });
      response.write(chunk(text));
    };
    let answers = "";
    for await (const event of turn.run(modelCall(target, call), config, until)) {
      if (event.type !== "text" || !event.text) continue;
      if (check) answers += event.text;
      else {
        planned = true;
        send(event.text);
      }
    }
    until.throwIfAborted();
    if (check) {
      const { text, approved } = safetyAnswers(check, answers);
      if (approved && plan === plans) approvals.push(approved);
      send(text);
    }
    response.end(`${chunk("", "stop")}data: [DONE]\n\n`);
  };

  const serve = async (request: IncomingMessage, response: ServerResponse) => {
    const left = new AbortController();
    response.once("close", () => left.abort());
    const until = deadlineSignal(CALL_MS, AbortSignal.any([signal, left.signal]));
    const started = performance.now();
    let outcome = "failed";
    // Until its body is read, any call may be the check a click waits for.
    let guards = true;
    let guess: Input | undefined;
    const work = async () => {
      const body = await readBody(request);
      const input = body && parsed(body);
      if (!input || input.model !== model) return;
      const call = callInput(input, target.model);
      const { check } = call;
      const ahead = !planned && plans < 2 && /^press #\d+$/.test(check?.action ?? "");
      guards = !ahead && (check?.guards ?? false);
      if (ahead) early = guess = call;
      else if (!check) {
        plans++;
        approvals = [];
        if (plans > 1) early = undefined;
      } else if (check.action === early?.check?.action) early = undefined;
      const plan = ahead ? undefined : plans;
      if (!(await mayAsk())) return;
      until.throwIfAborted();
      await reply(call, response, until, plan);
      outcome = "answered";
    };
    active++;
    try {
      if (request.method !== "POST" || request.url !== "/v1/chat/completions") return;
      if (++requests > budget || active > MAX_PARALLEL) return;
      await withAbort(work(), until);
    } catch (error) {
      // The reason can quote the provider or the screen, so it goes nowhere.
      if (error instanceof ClientError) outcome = "denied";
    } finally {
      active--;
      if (outcome !== "answered" && guess && early === guess) early = undefined;
      // Freefall may drop a plan it no longer needs. A dropped check it answers by itself.
      if (outcome !== "answered" && (signal.aborted || (left.signal.aborted && !guards)))
        outcome = "cancelled";
      const ms = Math.round(performance.now() - started);
      getLogger().info("freefall.model_call", { outcome, ms });
      if (outcome !== "answered" && outcome !== "cancelled") end();
    }
  };

  /** Asks the model the question of a check once more, now that its press is really there. */
  const askAgain = async ({ check, call }: Input) => {
    const until = deadlineSignal(CALL_MS, signal);
    const started = performance.now();
    const work = async () => {
      if (++requests > budget || !(await mayAsk())) throw new Error("No call left");
      let answers = "";
      for await (const event of turn.run(modelCall(target, call), config, until))
        if (event.type === "text") answers += event.text;
      until.throwIfAborted();
      return safetyAnswers(check!, answers).approved === check!.action;
    };
    let outcome = "failed";
    try {
      const yes = await withAbort(work(), until);
      outcome = "answered";
      return yes;
    } catch {
      end();
      return false;
    } finally {
      const ms = Math.round(performance.now() - started);
      getLogger().info("freefall.model_call", { outcome, ms });
    }
  };

  // Freefall keeps its connections: closing an idle one could cross its next check on the way in.
  const options = { maxHeaderSize: 8192, keepAliveTimeout: 0 };
  const server = createServer(options, (request, response) => {
    const { socket } = request;
    if (!timingSafeEqual(digest(request.headers.authorization ?? ""), expected)) {
      response.writeHead(401, { connection: "close" });
      return void response.end(() => socket.destroySoon());
    }
    strangers.delete(socket);
    void inTurn(serve, request, response);
  });
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  const end = () => {
    fail();
    close();
  };
  // Any local program can knock. A crowd that has not shown the token ends the session, because
  // Freefall could be in it: turning anyone away could leave a click without its check.
  server.on("connection", (socket: Socket) => {
    strangers.add(socket);
    socket.once("close", () => strangers.delete(socket));
    if (strangers.size > MAX_STRANGERS) end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.on("error", end);
  server.unref();
  if (signal.aborted) close();
  else signal.addEventListener("abort", close, { once: true });
  signal.throwIfAborted();
  const { port } = server.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${port}/v1`,
    model,
    token,
    /** Calls so far. One more than the budget when the session ended for going over it. */
    calls: () => requests,
    /** Whether the model said yes to this command, once for each yes. */
    async approved(action: string) {
      const at = approvals.indexOf(action);
      if (at >= 0) return approvals.splice(at, 1).length === 1;
      const question = early;
      if (question?.check?.action !== action) return false;
      early = undefined;
      return askAgain(question);
    },
  };
}
