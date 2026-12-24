import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { Context } from "@earendil-works/pi-ai";
import { ClientError, deadlineSignal } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import type { PilotTurn } from "@rakazo/secondfire/runtime";
import * as z from "zod";
import { sameModelTarget } from "../../../runtime/pi/pi-runtime-models.js";
import { modelCall, visionTarget } from "./model-call.js";
import { safetyAnswers, safetyCheck } from "./model-check.js";

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_REQUESTS = 128;
const MAX_PARALLEL = 16;
// Shorter than Freefall waits for a safety check (risk_timeout_s in continuous.py): past its own
// limit it would answer the check by itself.
const CALL_MS = 30_000;
const MAX_STRANGERS = 32;
const STRANGER_MS = 2000;

const ImageUrl = z.string().regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/);
const ChatRequest = z.object({
  model: z.string(),
  stream: z.literal(true),
  max_tokens: z.number().int().min(1).max(4096),
  temperature: z.number().min(0).max(2).optional(),
  messages: z.tuple([
    z.object({ role: z.literal("system"), content: z.string() }),
    z.object({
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
    }),
  ]),
});

function callInput(request: z.infer<typeof ChatRequest>) {
  const [system, user] = request.messages;
  const parts =
    typeof user.content === "string"
      ? [{ type: "text" as const, text: user.content }]
      : user.content.map((part) => {
          if (part.type === "text") return part;
          const [head, data] = part.image_url.url.split(",") as [string, string];
          return { type: "image" as const, data, mimeType: head.slice(5, -";base64".length) };
        });
  const context: Context = {
    systemPrompt: system.content,
    messages: [{ role: "user", content: parts, timestamp: Date.now() }],
  };
  const text = parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  return {
    check: safetyCheck(text),
    call: { context, maxTokens: request.max_tokens, temperature: request.temperature },
  };
}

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
 * Any call that ends without a whole answer runs `fail` first, which must stop the session:
 * Freefall answers a safety check that failed by itself and may still click.
 */
export async function openModelBridge(
  turn: PilotTurn,
  allowed: () => Promise<boolean>,
  signal: AbortSignal,
  fail: () => void,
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
  const strangers = new Map<Socket, NodeJS.Timeout>();
  const forget = (socket: Socket) => {
    clearTimeout(strangers.get(socket));
    strangers.delete(socket);
  };
  let requests = 0;
  let active = 0;

  const reply = async (
    { check, call }: ReturnType<typeof callInput>,
    response: ServerResponse,
    left: AbortSignal,
  ) => {
    const until = deadlineSignal(CALL_MS, AbortSignal.any([signal, left]));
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
      else send(event.text);
    }
    until.throwIfAborted();
    if (check) send(safetyAnswers(check, answers));
    response.end(`${chunk("", "stop")}data: [DONE]\n\n`);
  };

  const serve = async (request: IncomingMessage, response: ServerResponse) => {
    const left = new AbortController();
    response.once("close", () => left.abort());
    const started = performance.now();
    let outcome = "failed";
    active++;
    try {
      if (request.method !== "POST" || request.url !== "/v1/chat/completions") return;
      if (++requests > MAX_REQUESTS || active > MAX_PARALLEL) return;
      const body = await readBody(request);
      const input = body && parsed(body);
      if (!input || input.model !== model) return;
      // A backup or computer model took over: only a new session may use it.
      if (!sameModelTarget(turn.model(), config) || !(await allowed())) return;
      await reply(callInput(input), response, left.signal);
      outcome = "answered";
    } catch (error) {
      // The reason can quote the provider or the screen, so it goes nowhere.
      if (error instanceof ClientError) outcome = "denied";
    } finally {
      active--;
      if (outcome !== "answered" && (left.signal.aborted || signal.aborted)) outcome = "cancelled";
      const ms = Math.round(performance.now() - started);
      getLogger().info("freefall.model_call", { outcome, ms });
      // Freefall dropping a call is its own choice, and no click waits for that answer.
      if (outcome !== "answered" && outcome !== "cancelled") {
        fail();
        close();
      }
    }
  };

  const server = createServer({ maxHeaderSize: 8192 }, (request, response) => {
    const { socket } = request;
    if (!timingSafeEqual(digest(request.headers.authorization ?? ""), expected)) {
      response.writeHead(401, { connection: "close" });
      return void response.end(() => socket.destroySoon());
    }
    forget(socket);
    void inTurn(serve, request, response);
  });
  // Any local program can knock. Without the token a connection is short, and a crowd of them
  // pushes out its own oldest instead of taking a place from Freefall.
  server.on("connection", (socket: Socket) => {
    const [oldest] = strangers.keys();
    if (oldest && strangers.size >= MAX_STRANGERS) {
      forget(oldest);
      oldest.destroy();
    }
    strangers.set(
      socket,
      setTimeout(() => socket.destroy(), STRANGER_MS),
    );
    socket.once("close", () => forget(socket));
  });
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  if (signal.aborted) close();
  else signal.addEventListener("abort", close, { once: true });
  signal.throwIfAborted();
  const { port } = server.address() as AddressInfo;
  return { endpoint: `http://127.0.0.1:${port}/v1`, model, token };
}
