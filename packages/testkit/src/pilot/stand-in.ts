import childProcess from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { ComputerRef, PageBrowserCommand, SandboxProvider } from "@secondfire/adapter-kit";
import { approvalExpireJob } from "@secondfire/adapter-kit";
import { DockerSandboxProvider, FakeSandboxProvider } from "@secondfire/adapters";
import type { SecondfirePilot } from "@secondfire/contracts";
import { asSystem } from "@secondfire/db";
import { ensureUser, rpc } from "../screenshots/ios-screenshot-seed.js";

const PACKAGED_ENGINE = "/opt/secondfire-freefall";
const PAGE = fileURLToPath(new URL("./stand_in_page.py", import.meta.url));
const GUARD = fileURLToPath(
  new URL(
    "../../../../infra/sandboxes/computer/secondfire-freefall/tests/browser_guard.py",
    import.meta.url,
  ),
);

/** How long each piece took, in the order it ran. */
export type Pieces = Record<string, number[]>;
const add = (pieces: Pieces, piece: string, started: number) => {
  pieces[piece] ??= [];
  pieces[piece].push(performance.now() - started);
};
const timed = async <T>(pieces: Pieces, piece: string, work: () => Promise<T>) => {
  const started = performance.now();
  try {
    return await work();
  } finally {
    add(pieces, piece, started);
  }
};

type Message = { role: string; content: unknown };
const words = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => String(part?.text ?? "")).join("\n")
      : "";

/** The number Freefall gave to a control, in the list it sends with the picture. */
const numbered = (list: string, name: string) =>
  list.match(new RegExp(`^(#\\d+) \\w+ "${name}"`, "m"))?.[1];

/** What Freefall would be told by a model that always knows the next step. */
function planned(prompt: string) {
  // Freefall tells of a password field only that it is one.
  const password = prompt.match(/^(#\d+) securetextfield/m)?.[1];
  if (password) return `press ${password}\n`;
  if (prompt.includes("@posta.example")) {
    const [, to, text] = prompt.match(/scrivi a (\S+@posta\.example) «([^»]+)»/) ?? [];
    const send = numbered(prompt, "Invia messaggio");
    if (!send) return 'done "Non c\'è altro da fare"\n';
    if (prompt.includes('wrote in \\"Testo')) return `press ${send}\n`;
    return [
      `type ${numbered(prompt, "A")} "${to}"\n`,
      `type ${numbered(prompt, "Testo")} "${text}"\n`,
      `press ${send}\n`,
    ].join("");
  }
  if (
    prompt.includes("/form") ||
    prompt.includes("Invia richiesta") ||
    prompt.includes("ricevuta")
  ) {
    if (prompt.includes("allowed by the person")) return 'done "La richiesta è inviata"\n';
    const field = (name: string, text: string) => `type ${numbered(prompt, name)} "${text}"\n`;
    if (prompt.includes('wrote in \\"Nota'))
      return `press ${numbered(prompt, "Invia richiesta")}\n`;
    return [
      field("Cliente", "Bar Aurora"),
      field("Quantità", "12"),
      field("Nota", "Consegna al mattino"),
      `press ${numbered(prompt, "Invia richiesta")}\n`,
    ].join("");
  }
  if (prompt.includes("scheda D20")) {
    const open = numbered(prompt, "Apri scheda D20");
    return open ? `press ${open}\n` : 'done "La scheda è aperta"\n';
  }
  if (prompt.includes("scheda D14"))
    return `press ${numbered(prompt, "Apri scheda D14")}\ndone "La scheda è aperta"\n`;
  return `type ${numbered(prompt, "Filtra il listino")} "Vaso Argilla 40"\ndone "Il prezzo è mostrato"\n`;
}

const TOLD = [
  /Codice di ritiro: (\w{6})/,
  /Numero della ricevuta: (\w{6})/,
  /Vaso Argilla 40: ([\d,]+) EUR/,
];
type Call = { name: string; arguments: Record<string, unknown> };
/** The bot's own model: one call with Pilot, page steps without it, then the answer. */
function answered(messages: Message[], tools: string[]): string | Call {
  const at = messages.findLastIndex(({ role }) => role === "user");
  // The turn's own data travels in the same message, before or after the person's words.
  const [, url, task] = words(messages[at]?.content).match(/apri (https?:\S+) e (.+)/) ?? [];
  if (!url) return "Fatto.";
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool");
  const seen = words(results.at(-1)?.content);
  for (const told of TOLD) {
    const found = seen.match(told)?.[1];
    if (found) return `Ecco: ${found}`;
  }
  if (tools.includes("pilot_work"))
    return results.length
      ? "Non sono riuscito a finire."
      : { name: "pilot_work", arguments: { task, url } };
  if (!results.length) return { name: "browser_navigate", arguments: { url } };
  if (results.length > 1) return "Non sono riuscito a finire.";
  const fill = (ref: string, text: string) => ({ kind: "fill", ref, text });
  const actions = url.endsWith("/records")
    ? [{ kind: "click", ref: "e3" }]
    : url.endsWith("/catalog")
      ? [fill("e0", "Vaso Argilla 40")]
      : [
          fill("e0", "Bar Aurora"),
          fill("e1", "12"),
          fill("e2", "Consegna al mattino"),
          { kind: "click", ref: "e3" },
        ];
  return { name: "browser_act", arguments: { actions } };
}

async function fakeModel(
  pieces: Pieces,
  pace: { answerMs: number },
  asked: string[],
  plans: string[],
) {
  const server = createServer((request, response) => {
    if (request.method !== "POST") return void response.writeHead(404).end();
    void timed(pieces, "model", async () => {
      const sent = await read(request);
      asked.push(sent);
      const body = JSON.parse(sent) as {
        messages: Message[];
        tools?: Array<{ function: { name: string } }>;
      };
      const { messages } = body;
      const prompt = messages.map(({ content }) => words(content)).join("\n");
      let reply: string | Call;
      if (words(messages[0]?.content).startsWith("Evaluate each question")) {
        const { questions } = JSON.parse(words(messages.at(-1)?.content).trim());
        const answers = questions.map(({ name }: { name: string }) => ({
          name,
          score: 0,
          // Nothing is done yet where a site still asks to sign in.
          probability: name === "step_done" && !prompt.includes('button \\"Entra\\"') ? 1 : 0,
        }));
        reply = JSON.stringify({ answers });
      } else if (body.tools?.length)
        reply = answered(
          messages,
          body.tools.map((tool) => tool.function.name),
        );
      else if (prompt.includes("on the screen, and nothing else")) {
        plans.push(prompt);
        reply = planned(prompt);
      } else reply = "Prova";
      await sleep(pace.answerMs);
      const delta =
        typeof reply === "string"
          ? { content: reply }
          : {
              tool_calls: [
                {
                  index: 0,
                  id: randomUUID(),
                  type: "function",
                  function: { name: reply.name, arguments: JSON.stringify(reply.arguments) },
                },
              ],
            };
      const send = (value: unknown) => response.write(`data: ${JSON.stringify(value)}\n\n`);
      response.writeHead(200, { "content-type": "text/event-stream" });
      send({ id: "1", choices: [{ index: 0, delta, finish_reason: null }] });
      const finish_reason = typeof reply === "string" ? "stop" : "tool_calls";
      const usage = {
        prompt_tokens: Math.ceil(prompt.length / 4),
        completion_tokens: Math.ceil(JSON.stringify(reply).length / 4),
      };
      send({ id: "1", choices: [{ index: 0, delta: {}, finish_reason }], usage });
      response.end("data: [DONE]\n\n");
    }).catch((error) => {
      console.error("The stand-in model did not understand a request:", error);
      response.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function read(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

const pieceOf = (command: PageBrowserCommand) =>
  command.command === "freefall_pilot" ? `pilot ${command.op}` : "classic page";

/** The bot's screen, played by a Chromium of this machine and one process that has its commands. */
class Computer extends FakeSandboxProvider {
  private readonly boot = randomUUID();
  private readonly page;
  private readonly replies;
  private last: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly pieces: Pieces,
    port: number,
  ) {
    super();
    this.page = childProcess.spawn("python3", ["-B", PAGE, String(port)], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    this.replies = createInterface({ input: this.page.stdout })[Symbol.asyncIterator]();
  }
  endPage() {
    this.page.stdin.end();
  }
  override async provision(...args: Parameters<FakeSandboxProvider["provision"]>) {
    return { ...(await super.provision(...args)), kind: "docker" } as ComputerRef;
  }
  async pageBrowser({ botId }: ComputerRef, command: PageBrowserCommand) {
    if (command.command === "freefall_boot") return { ok: true, boot: this.boot };
    if (command.command === "freefall_stop") return { ok: true, stopped: true };
    // One Chromium plays both computers: here only the time each piece takes counts.
    if (command.command === "freefall_computer")
      return { ok: true, computer: { id: "pilot", botId: `pilot-${botId}`, boot: this.boot } };
    if (command.command === "purchase_check")
      return { ok: true, url: "http://127.0.0.1/", title: "" };
    const turn = this.last.then(() =>
      timed(this.pieces, pieceOf(command), async () => {
        this.page.stdin.write(`${JSON.stringify(command)}\n`);
        const { value } = await this.replies.next();
        if (!value) throw new Error("The page process ended");
        return JSON.parse(value) as never;
      }),
    );
    this.last = turn.catch(() => undefined);
    return turn;
  }
}

/** The bot's real computer, reached through a supervisor. */
class RealComputer extends DockerSandboxProvider {
  /** What the screen refused, and each end that was not sure, to tell why a job ended early. */
  readonly refused: string[] = [];
  constructor(
    private readonly pieces: Pieces,
    supervisor: string,
    token: string,
  ) {
    super(supervisor, token);
  }
  override async pageBrowser(...args: Parameters<DockerSandboxProvider["pageBrowser"]>) {
    const piece = pieceOf(args[1]);
    const found = await timed(this.pieces, piece, () => super.pageBrowser(...args));
    const { ended: end } = found as { ended?: { sure: boolean; leaked?: boolean } };
    if (!found.ok || (end && (!end.sure || end.leaked)))
      this.refused.push(`${piece}: ${JSON.stringify(found)}`);
    return found;
  }
}

/** Freefall as packaged, from a folder of this machine instead of the server's image. */
function useEngine(pieces: Pieces, folder: string) {
  const { spawn } = childProcess;
  childProcess.spawn = ((command: string, args: string[], options: object) => {
    if (!command.startsWith(`${PACKAGED_ENGINE}/`)) return spawn(command, args, options);
    const here = (value: string) => value.replace(PACKAGED_ENGINE, folder);
    const started = performance.now();
    const child = spawn(here(command), args.map(here), options);
    child.stdout?.once("data", () => add(pieces, "Freefall start", started));
    return child;
  }) as typeof spawn;
  // The product imports `spawn` by name: this is what makes it see the one above.
  syncBuiltinESMExports();
}

async function openChromium(binary: string) {
  const profile = mkdtempSync(path.join(tmpdir(), "pilot-measure-"));
  // Ends the browser with this program, however that ends.
  const child = childProcess.spawn(
    "python3",
    [
      ...["-B", GUARD, profile, binary],
      "--remote-debugging-port=0",
      "--headless",
      "--no-sandbox",
      "--no-first-run",
      // As `rakazo-browser` starts it: Pilot presses nothing in a browser that sends for a page later.
      "--disable-features=BackForwardCache,FetchLaterAPI,BackgroundFetch",
      "--window-size=1000,700",
      "--force-device-scale-factor=1",
      "about:blank",
    ],
    { stdio: ["pipe", "ignore", "pipe"], detached: true },
  );
  const port = await new Promise<number>((resolve, reject) => {
    let said = "";
    child.stderr!.on("data", (chunk) => {
      said += chunk;
      const found = said.match(/ws:\/\/[^:]+:(\d+)\//)?.[1];
      if (found) resolve(Number(found));
    });
    child.on("error", reject);
    child.on("close", () => reject(new Error("Chromium did not start")));
  });
  return {
    port,
    close: async () => {
      const closed = new Promise((resolve) => child.once("close", resolve));
      child.stdin!.end();
      await closed;
    },
  };
}

type Screen =
  | { chromium: string }
  /** A supervisor that runs the computer's image, with the folder it keeps the homes in. */
  | { supervisor: string; token: string; dataDir: string };

/** A whole Secondfire on this machine, with a model that plays a part: nothing leaves it. */
export async function openStandIn(
  database: string,
  { engine, answerMs, ...screen }: { engine: string; answerMs: number } & Screen,
) {
  const pieces: Pieces = {};
  const pace = { answerMs };
  const asked: string[] = [];
  /** Those of them that wanted a plan: one for each look. */
  const plans: string[] = [];
  const model = await fakeModel(pieces, pace, asked, plans);
  const real = "supervisor" in screen;
  const dataDir = real ? screen.dataDir : mkdtempSync(path.join(tmpdir(), "pilot-measure-data-"));
  const browser = real ? undefined : await openChromium(screen.chromium);
  const sandbox: SandboxProvider = real
    ? new RealComputer(pieces, screen.supervisor, screen.token)
    : new Computer(pieces, browser!.port);
  useEngine(pieces, engine);
  const { createApp } = await import("@secondfire/api/app");
  const handles = await createApp({
    databaseUrl: database,
    dataDir,
    sandboxProvider: real ? "docker" : "fake",
    sandbox,
    agentRuntime: "pi",
    wakeupDriver: "memory",
  });
  const listener = serve({ fetch: handles.app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => {
    if (listener.listening) resolve();
    else listener.once("listening", () => resolve());
  });
  const server = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  const email = `measure-${randomUUID()}@example.test`;
  const { headers } = await ensureUser(server, email, randomUUID(), "Misura");
  const { userId } = await rpc<{ userId: string }>(server, headers, "me");
  await rpc(server, headers, "models/connect", {
    provider: "openai-compatible",
    label: "Stand-in",
    baseUrl: model.baseUrl,
    modelId: "stand-in",
    supportsImages: true,
  });
  const created = await rpc<{ id: string }>(server, headers, "bots/create", {
    name: "Misura",
    title: "",
    description: "",
    instructions: "",
    notifyOnFinish: false,
  });
  const prisma = asSystem(handles.prisma, "pilot measure");
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: created.id } });
  const computer = await prisma.computer.create({
    data: {
      spaceId: bot.spaceId,
      userId,
      kind: "docker",
      scope: "dedicated",
      scopeKey: `bot:${bot.id}`,
      homeKey: bot.id,
    },
  });
  await prisma.bot.update({ where: { id: bot.id }, data: { computerId: computer.id } });
  // The person's own part: they saw who receives the screen and turned Pilot on.
  const { receivers } = await rpc<SecondfirePilot>(server, headers, "pilot/get", { botId: bot.id });
  const told = receivers.map(({ key }) => key);
  await rpc(server, headers, "pilot/set", { botId: bot.id, on: true, receivers: told });
  return {
    pieces,
    pace,
    /** Everything the model was ever sent. */
    asked,
    plans,
    refused: sandbox instanceof RealComputer ? sandbox.refused : [],
    prisma,
    /** The time to answer a card is over now. */
    expire: (runId: string, card: string) =>
      handles.jobs.enqueue(approvalExpireJob(runId, card, new Date())),
    target: { server, headers, botId: bot.id, place: { run: [], address: "127.0.0.1" } },
    close: async () => {
      await handles.stop().catch(() => undefined);
      await new Promise((resolve) => listener.close(resolve));
      if (sandbox instanceof Computer) sandbox.endPage();
      await browser?.close();
      model.close();
      if (!real) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
