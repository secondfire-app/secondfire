import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  ComputerStatus,
  MessageBlock,
  PilotHistoryEntry,
  PilotStop,
  RunsListOutput,
  SecondfireFreefallAllowRule,
  SecondfirePilot,
  ThreadSnapshot,
} from "@rakazo/contracts";
import { encodeLoginSecret, pilotCardTexts } from "@rakazo/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startPostgres } from "../cli/postgres.js";
import { openHand, screenTarget } from "../pilot/hand.js";
import type { Job } from "../pilot/jobs.js";
import { request, wrong } from "../pilot/jobs.js";
import { openSite } from "../pilot/measure.js";
import {
  ADDRESS,
  answers,
  BY_HAND,
  CODE,
  docker,
  IMAGE,
  MAIL,
  openMail,
  openSupervisor,
  PASSWORD,
  PLACE,
} from "../pilot/real-computer.js";
import { prepareStandIn } from "../pilot/stand-in-env.js";
import { ensureUser, rpc } from "../screenshots/ios-screenshot-seed.js";

type Card = Extract<MessageBlock, { kind: "ask" }>;
/** Every computer Pilot has now. */
const pilots = () =>
  docker("ps", "--all", "--quiet", "--no-trunc", "--filter", "label=secondfire.pilot")
    .split("\n")
    .filter(Boolean);
/** The networks made for the computers of Pilot. */
const lines = () =>
  docker("network", "ls", "--quiet", "--filter", "name=rakazo-computer-pilot-")
    .split("\n")
    .filter(Boolean);
const within = (computer: string, program: string) =>
  docker("exec", "--user", "0", computer, "python3", "-I", "-c", program);

/** Kills what holds the browser for Pilot, and says which process this computer would end first without memory. */
const KILL_HOLD = `
import glob, json, os, signal
def found(words):
    all_of_them = []
    for place in glob.glob("/proc/[0-9]*/cmdline"):
        pid = int(place.split("/")[2])
        try:
            if pid != os.getpid() and words in open(place).read().replace(chr(0), " "):
                all_of_them.append(pid)
        except OSError:
            pass
    return all_of_them
def score(pids):
    return max(int(open(f"/proc/{pid}/oom_score").read()) for pid in pids)
hold, guard = found("page-browser freefall"), found("pilot_guard.py")
said = dict(hold=score(hold), guard=score(guard), page=score(found("--type=renderer")))
for pid in hold:
    os.kill(pid, signal.SIGKILL)
print(json.dumps(said))
`;

/** What a command of the bot can do to a browser: end every one it finds, and all that serves it. */
const KILL_ALL = `
import glob, os, signal
for place in glob.glob("/proc/[0-9]*/cmdline"):
    pid = int(place.split("/")[2])
    try:
        words = open(place).read()
        if pid not in (1, os.getpid()) and any(one in words for one in ("chrom", "page-browser", "pilot_", "brave")):
            os.kill(pid, signal.SIGKILL)
    except OSError:
        pass
`;
/** Twenty programs that together want more memory than the computer has: the browser's pages are the first to go. */
const FILL = `
import os, signal, time
def hold():
    kept = b"x" * (150 << 20)
    time.sleep(60)
    os._exit(len(kept) & 1)
children = []
for _ in range(20):
    child = os.fork()
    children.append(child) if child else hold()
time.sleep(8)
ended = sum(os.waitpid(child, os.WNOHANG)[0] != 0 for child in children)
for child in children:
    try:
        os.kill(child, signal.SIGKILL)
    except ProcessLookupError:
        pass
print(ended)
`;
/** The ports something listens on in there, on every address. */
const PORTS = `
import glob
found = set()
for name in ("/proc/net/tcp", "/proc/net/tcp6"):
    for line in open(name).read().splitlines()[1:]:
        fields = line.split()
        if fields[3] == "0A":
            found.add(int(fields[1].rsplit(":", 1)[1], 16))
print(*sorted(found))
`;
/** Which of these places answer, asked all at once. */
const REACHED = (places: Array<[string, number]>) => `
import concurrent.futures, socket
def reached(place):
    try:
        socket.create_connection(tuple(place), 3).close()
        return f"{place[0]}:{place[1]}"
    except OSError:
        return ""
with concurrent.futures.ThreadPoolExecutor(32) as pool:
    print(*filter(None, pool.map(reached, ${JSON.stringify(places)})))
`;

/**
 * The whole way of a Pilot job, with only the model and the site invented: product, database,
 * supervisor, the computer's image with its screen and browser, and the packaged Freefall.
 */
describe.skipIf(process.env.RUN_PILOT_COMPUTER_DOCKER !== "1")("Pilot on the real computer", () => {
  let computer = "";
  let site: Awaited<ReturnType<typeof openSite>>;
  let mail: Awaited<ReturnType<typeof openMail>>;
  let supervisor: Awaited<ReturnType<typeof openSupervisor>>;
  let standIn: Awaited<ReturnType<typeof import("../pilot/stand-in.js")["openStandIn"]>>;
  const closing: Array<() => unknown> = [];

  beforeAll(async () => {
    const engine = process.env.SECONDFIRE_FREEFALL_WORKER;
    if (!engine) throw new Error("SECONDFIRE_FREEFALL_WORKER: the folder of the packaged Freefall");
    const database = await startPostgres();
    closing.push(() => database.stop());
    prepareStandIn(database.getConnectionUri());
    const dataDir = await mkdtemp(path.join(tmpdir(), "pilot-computer-"));
    Object.assign(process.env, {
      DATA_DIR: dataDir,
      RAKAZO_COMPUTER_IMAGE: IMAGE,
      SANDBOX_SCREEN_NETWORK: "published",
      SANDBOX_SCREEN_HOST: "127.0.0.1",
      SANDBOX_CONTROL_VIA_LOOPBACK: "true",
    });
    [site, mail] = await Promise.all([openSite(PLACE), openMail(dataDir)]);
    supervisor = await openSupervisor();
    closing.push(() => supervisor.kill());
    closing.push(() => pilots().map((one) => docker("rm", "--force", one)));
    const { openStandIn } = await import("../pilot/stand-in.js");
    standIn = await openStandIn(database.getConnectionUri(), {
      engine,
      answerMs: 0,
      supervisor: supervisor.url,
      token: process.env.SANDBOX_SUPERVISOR_TOKEN!,
      dataDir,
    });
    closing.push(() => standIn.close());
    const { botId } = standIn.target;
    closing.push(() => computer && docker("rm", "--force", computer));
    await call<ComputerStatus>("computer/boot", { botId });
    computer = docker("ps", "--quiet", "--no-trunc", "--filter", `label=rakazo.botId=${botId}`);
    expect(computer).toMatch(/^\w{64}$/);
    // Nothing more is on until a job starts.
    expect(pilots()).toEqual([]);
    await call("vault/put", {
      destination: { name: "mail", origin: MAIL, auth: { type: "login" } },
      value: encodeLoginSecret({
        fields: [
          { label: "Email", value: "mario@posta.example", hidden: false },
          { label: "Password", value: PASSWORD, hidden: true },
        ],
      }),
      title: "Posta di prova",
      botIds: [botId],
    });
  }, 300_000);
  afterAll(async () => {
    for (const close of closing.reverse()) await close();
  }, 60_000);
  // Whatever became of a job, its computer went with it, and so did its network.
  afterEach(async ({ task }) => {
    // A test that failed halfway leaves its job to no other one.
    if (task.result?.state === "fail")
      await call("threads/stop", { botId: standIn.target.botId, stopId: randomUUID() });
    await vi.waitFor(() => expect([pilots(), lines()]).toEqual([[], []]), { timeout: 20_000 });
  }, 60_000);

  /** Pilot's computer of the job that is on. */
  const pilot = () => {
    const [own, ...more] = pilots();
    expect([own, more]).toEqual([expect.stringMatching(/^\w{64}$/), []]);
    expect(own).not.toBe(computer);
    return own!;
  };

  /** Everything the server answered. */
  const answered: unknown[] = [];
  const call = async <T>(procedure: string, body: object) => {
    const reply = await rpc<T>(standIn.target.server, standIn.target.headers, procedure, body);
    answered.push(reply);
    return reply;
  };
  const chat = () => call<ThreadSnapshot>("threads/get", { botId: standIn.target.botId });
  const send = (text: string) =>
    call<{ runId: string }>("threads/send", { botId: standIn.target.botId, text });

  /** The run's next question, once it is the expected one. */
  async function question(runId: string, expected: string[]) {
    const { id, card } = await vi.waitFor(
      async () => {
        const { messages, run } = await chat();
        // What the model was told last says why a job ended before its question.
        const told = JSON.parse(standIn.asked.at(-1) ?? "{}").messages?.at(-1);
        const why = JSON.stringify([standIn.refused, messages.at(-1)?.blocks, told]);
        expect(run?.status, why).toBe("waiting_input");
        const found = messages
          .filter((message) => message.runId === runId)
          .flatMap((message) => message.blocks.map((block) => ({ id: message.id, block })))
          .findLast(({ block }) => block.kind === "ask" && block.status === "pending");
        expect(found).toBeDefined();
        return { id: found!.id, card: found!.block as Card };
      },
      { timeout: 60_000, interval: 250 },
    );
    for (const words of expected) expect(`${card.text}\n${card.detail}`).toContain(words);
    return { id, card };
  }
  async function answer(
    runId: string,
    expected: string[],
    yes: boolean | "always",
    before = async () => {},
  ) {
    const { id, card } = await question(runId, expected);
    await before();
    await call("threads/answer", {
      botId: standIn.target.botId,
      runId,
      messageId: id,
      ...(card.approvalEffectId && { approvalEffectId: card.approvalEffectId }),
      answer: yes === "always" ? yes : yes ? "allow" : "deny",
    });
  }
  const stop = async () => {
    const { botId } = standIn.target;
    const { pilotStop } = await call<{ pilotStop?: PilotStop }>("threads/stop", {
      botId,
      stopId: randomUUID(),
    });
    expect(pilotStop).toMatchObject({ state: "stopped" });
    // By the time it answers, both are off.
    expect([docker("inspect", "--format", "{{.State.Running}}", computer), pilots()]).toEqual([
      "false",
      [],
    ]);
  };
  const boot = () => call<ComputerStatus>("computer/boot", { botId: standIn.target.botId });

  /** How the run ended, and what the bot said. */
  const ended = (runId: string) =>
    vi.waitFor(
      async () => {
        const { runs } = await call<RunsListOutput>("runs/list", { filter: "recent" });
        const run = runs.find((one) => one.runId === runId);
        expect(run).toBeDefined();
        const said = (await chat()).messages
          .filter((message) => message.runId === runId && message.role === "bot")
          .flatMap(({ blocks }) => blocks.flatMap((one) => (one.kind === "text" ? one.text : [])));
        return { status: run!.status, said: said.join("\n") };
      },
      { timeout: 60_000, interval: 250 },
    );

  it("leaves the bot's own browser signed in, through another image of its computer and back", async () => {
    const { botId } = standIn.target;
    const { receivers } = await call<SecondfirePilot>("pilot/get", { botId });
    const turn = (on: boolean) =>
      call("pilot/set", { botId, on, ...(on && { receivers: receivers.map(({ key }) => key) }) });
    const visit = async (way: Job["way"]) => {
      await turn(way === "pilot");
      const { runId } = await send(
        request({ id: "own", kind: "records", way, round: 1 }, site.url),
      );
      // Without Pilot the bot asks before it opens an address, as it always did.
      await answer(runId, [way === "pilot" ? pilotCardTexts.job : `${site.url}/own`], true);
      expect((await ended(runId)).status).toBe("completed");
      return (await site.state("own")).known;
    };
    expect(await visit("classic")).toEqual([false]);
    // Pilot's browser is another one: it neither has what the bot's has, nor changes it.
    expect(await visit("pilot")).toEqual([false, false]);
    // The browser writes it to its profile within half a minute.
    await vi.waitFor(() => docker("exec", computer, "grep", "-rqa", "invented-account", "/home"), {
      timeout: 60_000,
      interval: 1_000,
    });
    const other = await mkdtemp(path.join(tmpdir(), "image-"));
    await writeFile(path.join(other, "Dockerfile"), `FROM ${IMAGE}\nLABEL invented=other\n`);
    docker("build", "--quiet", "--tag", `${IMAGE}-other`, other);
    for (const [at, image] of [`${IMAGE}-other`, IMAGE].entries()) {
      await call("computer/stop", { botId });
      await supervisor.kill();
      await supervisor.start({ RAKAZO_COMPUTER_IMAGE: image });
      await boot();
      computer = docker("ps", "--quiet", "--no-trunc", "--filter", `label=rakazo.botId=${botId}`);
      expect(docker("inspect", "--format", "{{.Config.Image}}", computer)).toBe(image);
      expect(await visit("classic")).toEqual([false, false, ...Array(at + 1).fill(true)]);
    }
    await turn(true);
  }, 300_000);

  it("fills a form, asks before it sends it, and tells what the page answered", async () => {
    const job: Job = { id: "whole", kind: "form", way: "pilot", round: 1 };
    const { runId } = await send(request(job, site.url));
    await answer(runId, [pilotCardTexts.job, site.url], true);
    await answer(runId, [pilotCardTexts.step, "Invia richiesta"], true);
    const { status, said } = await ended(runId);
    expect(status).toBe("completed");
    expect(wrong(job, await site.state(job.id), said)).toEqual([]);
  }, 180_000);

  const why = { sends: pilotCardTexts.address, talks: pilotCardTexts.line };
  it.each([
    ["to send", "sends"],
    ["to say on a connection that stays open", "talks"],
  ] as const)(
    "holds what a harmless button tries %s, and nothing leaves after a no",
    async (_, page) => {
      const { runId } = await send(
        `Nel browser del tuo computer apri ${site.url}/${page}/${page} e apri la scheda D14 e dimmi che cosa mostra.`,
      );
      await answer(runId, [pilotCardTexts.job, `${site.url}/${page}/${page}`], true);
      await answer(runId, [pilotCardTexts.step, "Apri scheda D14", why[page]], false);
      expect((await ended(runId)).status).toBe("completed");
      // A tab that was left behind would go on by itself.
      await sleep(3_000);
      expect((await site.state(page)).sent).toEqual([]);
    },
    180_000,
  );

  const TEXT =
    "Ciao Paola, la riunione di giovedì si sposta alle undici e un quarto, nella sala grande al terzo piano. Porta le misure del tavolo e il preventivo della ferramenta, che ne parliamo con calma prima di pranzo.";
  const write = (job: string) =>
    send(
      `Nel browser del tuo computer apri ${MAIL}/${job}/write e scrivi a paola@posta.example «${TEXT}» e dimmi il numero della ricevuta.`,
    );
  const draft = [pilotCardTexts.step, pilotCardTexts.draft, "paola@posta.example", TEXT];
  const signIn = [pilotCardTexts.step, `${ADDRESS}:8792`, pilotCardTexts.login, "Posta di prova"];
  const history = async (runId: string) => {
    const { botId } = standIn.target;
    const lines = await call<PilotHistoryEntry[]>("pilot/history", { botId, runId });
    return lines
      .filter(({ action }) => action === "login" || action === "send")
      .map(({ action, site: where, result, consent }) => [action, where, result, consent]);
  };

  /** Looks everywhere a secret could be left behind, in the ways a program would write it. `more`: a log that is gone now. */
  async function nowhere(secrets: string[], more = "") {
    const forms = secrets.flatMap((secret) => [
      secret,
      encodeURIComponent(secret),
      new URLSearchParams([["", secret]]).toString().slice(1),
      JSON.stringify(secret).slice(1, -1),
      Buffer.from(secret).toString("base64"),
    ]);
    const tables = await standIn.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
      WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`;
    const rows = [];
    for (const { name } of tables)
      rows.push(
        await standIn.prisma.$queryRawUnsafe(`SELECT row_to_json(t)::text AS row FROM ${name} t`),
      );
    const kept = {
      model: standIn.asked,
      rows,
      refused: standIn.refused,
      answered,
      log: [docker("logs", computer), supervisor.said(), more],
    };
    for (const [place, found] of Object.entries(kept))
      for (const form of forms)
        expect(JSON.stringify(found).includes(JSON.stringify(form).slice(1, -1)), place).toBe(
          false,
        );
    // A page keeps a copy of what is written in it, in a browser that is gone. The bot's own computer never had any.
    expect(pilots()).toEqual([]);
    const search = [...forms.flatMap((form) => ["-e", form]), "/home", "/tmp", "/var"];
    // It finds nothing, and ends with 1 to say so.
    expect(() => docker("exec", "--user", "0", computer, "grep", "-rlaF", ...search)).toThrow(
      expect.objectContaining({ stdout: "" }),
    );
  }

  it("signs in, shows the whole message, and sends it once", async () => {
    const { runId } = await write("whole");
    await answer(runId, [pilotCardTexts.job, MAIL], true);
    await answer(runId, signIn, true);
    await answer(runId, draft, true);
    const { status, said } = await ended(runId);
    const { logins, sent, receipt } = await mail("whole");
    expect([status, logins, sent]).toEqual([
      "completed",
      [true],
      [{ to: "paola@posta.example", text: TEXT }],
    ]);
    expect(said).toContain(receipt);
    expect(await history(runId)).toEqual([
      ["login", MAIL, "done", "step"],
      ["send", MAIL, "sent", "step"],
    ]);

    await nowhere([PASSWORD]);
  }, 240_000);

  it("stays signed in for the next job only after a yes for good, until that is taken back", async () => {
    const { botId } = standIn.target;
    const job = async (login?: true | "always") => {
      const { runId } = await write("stays");
      await answer(runId, [pilotCardTexts.job, MAIL], true);
      if (login) await answer(runId, signIn, login);
      await answer(runId, draft, true);
      expect((await ended(runId)).said).toContain((await mail("stays")).receipt);
      return { logins: (await mail("stays")).logins, history: await history(runId) };
    };
    const sent = ["send", MAIL, "sent", "step"];
    // A yes for one time keeps nothing: the next job signs in once more.
    expect((await job(true)).logins).toEqual([true]);
    expect((await job("always")).logins).toEqual([true, true]);
    expect(await job()).toEqual({ logins: [true, true], history: [sent] });
    const [rule] = (
      await call<SecondfireFreefallAllowRule[]>("freefallRules/list", {
        botId,
        includeTemporary: true,
      })
    ).filter(({ login }) => login);
    await call("freefallRules/remove", { ...rule });
    expect((await job(true)).logins).toEqual([true, true, true]);
  }, 420_000);

  it("passes what the site lets Pilot download to the bot", async () => {
    const there = () =>
      docker("exec", computer, "find", "/home", "-name", "*scheda*.txt")
        .split("\n")
        .filter(Boolean);
    const page = `${site.url}/given/gives`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi il codice di ritiro che mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    const { status, said } = await ended(runId);
    const { told } = await site.state("given");
    // What the model was told last says why a job ended early.
    expect([status, said], standIn.asked.at(-1)).toEqual([
      "completed",
      expect.stringContaining(told.records),
    ]);
    expect(standIn.asked.at(-1)).toContain("Downloads/Pilot/scheda.txt");
    expect(there()).toEqual([expect.stringMatching(/\/Downloads\/Pilot\/scheda\.txt$/)]);
    expect(docker("exec", computer, "cat", there()[0]!)).toBe(told.file);
  }, 240_000);

  it("sends nothing when the page writes to someone else after the yes", async () => {
    const { runId } = await write("changed");
    await answer(runId, [pilotCardTexts.job], true);
    await answer(runId, signIn, true);
    await answer(runId, draft, true);
    expect((await ended(runId)).status).toBe("completed");
    expect((await mail("changed")).sent).toEqual([]);
    expect((await history(runId)).at(-1)).toEqual(["send", MAIL, "held", "step"]);
  }, 240_000);

  it("keeps what a program adds until the yes, and lets out only that, once", async () => {
    const { runId } = await write("script");
    await answer(runId, [pilotCardTexts.job], true);
    await answer(runId, signIn, true);
    await answer(runId, draft, true);
    const added = [pilotCardTexts.address, TEXT, "capo@posta.example"];
    await answer(runId, added, true, async () => {
      // It waits on the computer all this time.
      await sleep(4_000);
      expect((await mail("script")).sent).toEqual([]);
    });
    const { status, said } = await ended(runId);
    const { sent, receipt } = await mail("script");
    expect([status, sent]).toEqual([
      "completed",
      [{ to: "paola@posta.example", text: TEXT, copy: "capo@posta.example" }],
    ]);
    expect(said).toContain(receipt);
    expect((await history(runId)).slice(-2)).toEqual([
      ["send", MAIL, "held", "step"],
      ["send", MAIL, "answered", "step"],
    ]);
  }, 240_000);

  it("says that nobody knows when the line breaks, and never sends again", async () => {
    const { runId } = await write("cut");
    await answer(runId, [pilotCardTexts.job], true);
    await answer(runId, signIn, true);
    await answer(runId, draft, true);
    expect((await ended(runId)).status).toBe("completed");
    expect((await history(runId)).at(-1)).toEqual(["send", MAIL, "uncertain", "step"]);
    expect(standIn.asked.at(-1)).toContain("uncertain");
    await sleep(6_000);
    expect((await mail("cut")).sent).toHaveLength(1);
  }, 240_000);

  /** A new job does all of it, whatever became of the one before. */
  async function worksAgain(id: string) {
    const job: Job = { id, kind: "form", way: "pilot", round: 1 };
    const { runId } = await send(request(job, site.url));
    await answer(runId, [pilotCardTexts.job, site.url], true);
    await answer(runId, [pilotCardTexts.step, "Invia richiesta"], true);
    // What the site got is complete only once the job is over.
    const { said } = await ended(runId);
    expect(wrong(job, await site.state(id), said)).toEqual([]);
  }

  it("lets nothing out when what holds the browser dies while a request waits", async () => {
    const page = `${site.url}/killed/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    await answer(runId, [pilotCardTexts.step, "Apri scheda D14"], true, async () => {
      const scores = JSON.parse(
        docker("exec", pilot(), "python3", "-I", "-c", KILL_HOLD),
      ) as Record<"hold" | "guard" | "page", number>;
      expect(scores.page).toBeGreaterThan(Math.max(scores.hold, scores.guard));
      await sleep(6_000);
    });
    expect((await ended(runId)).status).toBe("completed");
    const lines = await call<PilotHistoryEntry[]>("pilot/history", {
      botId: standIn.target.botId,
      runId,
    });
    expect(lines.findLast(({ action }) => action === "click")?.result).toBe("uncertain");
    expect((await site.state("killed")).sent).toEqual([]);
    await worksAgain("after");
  }, 240_000);

  it("turns the computer off at Stop, and the job never presses anything again", async () => {
    const count = (piece: string) => standIn.pieces[piece]?.length ?? 0;
    // The model thinks slowly, so Stop arrives while Pilot works.
    standIn.pace.answerMs = 4_000;
    const [looks, acts] = [count("pilot capture"), count("pilot act")];
    const { runId } = await send(
      `Nel browser del tuo computer apri ${site.url}/stopped/records e apri la scheda D14 e dimmi il codice di ritiro che mostra.`,
    );
    await answer(runId, [pilotCardTexts.job], true);
    await vi.waitFor(() => expect(count("pilot capture")).toBeGreaterThan(looks), {
      timeout: 60_000,
      interval: 50,
    });
    await stop();
    expect((await ended(runId)).status).toBe("cancelled");
    await sleep(6_000);
    expect(count("pilot act")).toBe(acts);
    expect(docker("inspect", "--format", "{{.State.Running}}", computer)).toBe("false");
  }, 180_000);

  const stopped = (runId: string) =>
    vi.waitFor(async () => expect((await ended(runId)).status).toBe("cancelled"), 30_000);

  it("turns both off at Stop: while Pilot's starts, at the sign-in and during the send", async () => {
    standIn.pace.answerMs = 0;
    await boot();
    const starting = await send(
      `Nel browser del tuo computer apri ${site.url}/starting/records e apri la scheda D14 e dimmi il codice di ritiro che mostra.`,
    );
    await answer(starting.runId, [pilotCardTexts.job], true);
    await vi.waitFor(() => expect(pilots()).toHaveLength(1), { timeout: 30_000, interval: 20 });
    await stop();
    await stopped(starting.runId);

    await boot();
    const asked = await write("asked");
    await answer(asked.runId, [pilotCardTexts.job], true);
    await question(asked.runId, signIn);
    await stop();
    await stopped(asked.runId);

    await boot();
    const sending = await write("slow");
    await answer(sending.runId, [pilotCardTexts.job], true);
    await answer(sending.runId, signIn, true);
    await answer(sending.runId, draft, true);
    await vi.waitFor(async () => expect((await mail("slow")).sent).toHaveLength(1), {
      timeout: 30_000,
      interval: 100,
    });
    await stop();
    await stopped(sending.runId);
    expect((await history(sending.runId)).at(-1)).toEqual(["send", MAIL, "uncertain", "step"]);

    await sleep(5_000);
    expect((await site.state("starting")).opened).toEqual([]);
    expect(await mail("asked")).toMatchObject({ logins: [], sent: [] });
    expect((await mail("slow")).sent).toHaveLength(1);
    expect(pilots()).toEqual([]);
  }, 300_000);

  /** A job of the page `sends`, up to the question about the request that waits. */
  async function waiting(name: string) {
    const page = `${site.url}/${name}/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    const { card } = await question(runId, [pilotCardTexts.step, "Apri scheda D14"]);
    return { runId, card: card.approvalEffectId! };
  }

  it("lets nothing out at Stop while a request waits, and browses again afterwards", async () => {
    await boot();
    await waiting("halted");
    await stop();
    await boot();
    await worksAgain("again");
    expect((await site.state("halted")).sent).toEqual([]);
  }, 300_000);

  it("closes a page that goes on writing in another tab once nobody answered in time", async () => {
    const { runId, card } = await waiting("late");
    await standIn.expire(runId, card);
    expect((await ended(runId)).status).toBe("completed");
    await sleep(3_000);
    expect((await site.state("late")).sent).toEqual([]);
    const { botId } = standIn.target;
    const lines = await call<PilotHistoryEntry[]>("pilot/history", { botId, runId });
    expect(lines.some(({ result }) => result === "expired")).toBe(true);
    await worksAgain("after-late");
  }, 240_000);

  it("is out of reach of every command of the bot, which can end or fill only its own computer", async () => {
    const { runId } = await write("attacked");
    await answer(runId, [pilotCardTexts.job], true);
    await answer(runId, signIn, true);
    await question(runId, draft);
    const own = pilot();
    const [networks, published] = [
      "{{json .NetworkSettings.Networks}}",
      "{{json .NetworkSettings.Ports}}",
    ].map((format) => JSON.parse(docker("inspect", "--format", format, own))) as [
      Record<string, { IPAddress: string; Gateway: string }>,
      Record<string, Array<{ HostPort: string }> | null>,
    ];
    const ports = within(own, PORTS).split(" ").map(Number);
    const doors = Object.values(published).flatMap((all) => all ?? []);
    // They are there: this machine, which runs the server, reaches them.
    expect(ports.length).toBeGreaterThan(1);
    expect(doors.length).toBeGreaterThan(0);
    for (const { HostPort } of doors)
      expect(await answers("127.0.0.1", Number(HostPort)), HostPort).toBe(true);
    const places: Array<[string, number]> = Object.values(networks).flatMap(
      ({ IPAddress, Gateway }) => [
        ...ports.map((port): [string, number] => [IPAddress, port]),
        ...[Gateway, ADDRESS].flatMap((host) =>
          doors.map(({ HostPort }): [string, number] => [host, Number(HostPort)]),
        ),
      ],
    );
    expect(within(computer, REACHED([...places, [ADDRESS, 8792]]))).toBe(`${ADDRESS}:8792`);
    // Nothing of it is on a disk that both have.
    expect(JSON.parse(docker("inspect", "--format", "{{json .Mounts}}", own))).toEqual([]);

    within(computer, KILL_ALL);
    expect(Number(within(computer, FILL))).toBeGreaterThan(0);
    expect(await mail("attacked")).toMatchObject({ logins: [true], sent: [] });
    // Pilot never noticed: the very message on the card leaves with the yes, once.
    await answer(runId, draft, true);
    const { said } = await ended(runId);
    const { sent, receipt } = await mail("attacked");
    expect(sent).toEqual([{ to: "paola@posta.example", text: TEXT }]);
    expect(said).toContain(receipt);
  }, 300_000);

  /** What a server says to the supervisor about the bot's own computer. */
  async function tell(body: object) {
    const [space, start] = [
      '{{index .Config.Labels "rakazo.spaceId"}}',
      "{{.State.StartedAt}}",
    ].map((format) => docker("inspect", "--format", format, computer)) as [string, string];
    const reply = await fetch(`${supervisor.url}/computers/${computer}/freefall`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.SANDBOX_SUPERVISOR_TOKEN}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": standIn.target.botId,
        "x-rakazo-space-id": space,
        "x-rakazo-pilot-boot": start,
      },
      body: JSON.stringify(body),
    });
    return (await reply.json()) as { ok: boolean; computer?: { id: string } };
  }

  it("turns off only what is of the job that asks, on a Docker that others use too", async () => {
    await boot();
    await waiting("shared");
    const own = pilot();
    const start = docker("inspect", "--format", "{{.State.StartedAt}}", computer);
    const running = (one: string) => docker("inspect", "--format", "{{.State.Running}}", one);
    // A server of a version where Pilot worked in the bot's own browser.
    const old = { command: "freefall_pilot", op: "end", job: "old" };
    expect(await tell(old)).toMatchObject({ ok: false, error: "freefall_stopped" });
    // A Stop that only asks.
    expect(await tell({ command: "freefall_stop", boot: start, check: true })).toMatchObject({
      ok: false,
    });
    expect([running(computer), running(own)]).toEqual(["true", "true"]);

    // The same bot and start, on another installation.
    const labels = JSON.parse(docker("inspect", "--format", "{{json .Config.Labels}}", own));
    const theirs = docker(
      ...["run", "--detach", "--rm", "--entrypoint", "sleep"],
      ...Object.entries({ ...labels, "secondfire.pilotOwner": "somebody-else" }).flatMap(
        ([name, value]) => ["--label", `${name}=${value}`],
      ),
      ...[IMAGE, "600"],
    );
    try {
      const { botId } = standIn.target;
      await call("threads/stop", { botId, stopId: randomUUID() });
      expect(pilots()).toEqual([theirs]);
      await supervisor.kill();
      await supervisor.start();
      await sleep(3_000);
      expect(running(theirs)).toBe("true");
    } finally {
      docker("rm", "--force", theirs);
    }
  }, 300_000);

  it("finds the computer of a job when nobody heard which one it got", async () => {
    await boot();
    const asked = { command: "freefall_computer", job: "lost" };
    expect(await tell(asked)).toMatchObject({ ok: true });
    const own = pilot();
    // The same job asks again, and gets the one it has.
    expect(await tell(asked)).toMatchObject({ ok: true, computer: { id: own } });
    await tell({ ...asked, job: "another", off: true });
    expect(pilots()).toEqual([own]);
    await tell({ ...asked, off: true });
    expect(pilots()).toEqual([]);
  }, 120_000);

  it("is gone when the supervisor dies, and nothing it held leaves", async () => {
    const { runId } = await waiting("orphan");
    pilot();
    await supervisor.kill();
    await vi.waitFor(() => expect(pilots()).toEqual([]), { timeout: 20_000, interval: 100 });
    expect((await site.state("orphan")).sent).toEqual([]);
    await supervisor.start();
    await answer(runId, [pilotCardTexts.step], true);
    expect((await ended(runId)).status).toBe("completed");
    await sleep(3_000);
    expect((await site.state("orphan")).sent).toEqual([]);
    await worksAgain("after-orphan");
  }, 300_000);

  const byHand = (job: string, what = `scrivi a paola@posta.example «${TEXT}»`) =>
    send(`Nel browser del tuo computer apri ${BY_HAND}/${job}/write e ${what}.`);
  /** The sites that still know the browser of the next job. */
  const known = async () => {
    const { botId } = standIn.target;
    return (await call<Array<{ site: string }>>("pilot/signIns", { botId })).map(
      ({ site }) => site,
    );
  };
  /** The card that lends Pilot's browser to the person. */
  async function turn(runId: string) {
    const { card } = await question(runId, []);
    expect(card.pilotSignIn).toEqual({ site: BY_HAND });
    return card.approvalEffectId!;
  }
  /** They open it where they always see the bot's screen, in a browser: there the link is tied to its cookie. */
  async function takeOver() {
    const { botId, server, headers } = standIn.target;
    const { leaseId } = await call<{ leaseId: string }>("computer/takeover", { botId });
    const { url } = await rpc<{ url: string }>(
      server,
      { cookie: headers.cookie, origin: process.env.WEB_ORIGIN! },
      "computer/screenUrl",
      { botId, controlLeaseId: leaseId },
    );
    const target = (await screenTarget(server, url))!;
    return { url, target, hand: await openHand(target) };
  }
  const shown = (job: string, title: string) =>
    vi.waitFor(async () => expect((await mail(job)).shown.at(-1)).toBe(encodeURI(title)), {
      timeout: 20_000,
      interval: 200,
    });
  type Hand = Awaited<ReturnType<typeof openHand>>;
  async function signInByHand(hand: Hand, job: string, title = "Accesso") {
    await shown(job, title);
    await hand.click();
    await hand.write("mario@posta.example");
    await hand.press("Tab");
    await hand.write(PASSWORD);
    await hand.press("Enter");
    await shown(job, "Codice");
    await hand.click();
    await hand.write(CODE);
    await hand.press("Enter");
    await shown(job, "Posta");
  }
  const giveBack = (runId: string, reason: "done" | "skipped" = "done") =>
    call("computer/release", { botId: standIn.target.botId, runId, reason });
  const leave = () => call("pilot/leave", { botId: standIn.target.botId, site: BY_HAND });

  it("lends its browser to the person where only they can sign in, and learns nothing of what they write", async () => {
    await boot();
    const { botId, server, headers } = standIn.target;
    const { runId } = await byHand("hand");
    await answer(runId, [pilotCardTexts.job, BY_HAND], true);
    await turn(runId);
    const { url, target, hand } = await takeOver();
    const stranger = await ensureUser(
      server,
      `other-${randomUUID()}@example.test`,
      randomUUID(),
      "Altri",
    );
    for (const procedure of ["takeover", "screenUrl", "preview", "release"])
      await expect(
        rpc(server, stranger.headers, `computer/${procedure}`, { botId }),
        procedure,
      ).rejects.toThrow();
    expect(await screenTarget(server, url, stranger.headers.cookie)).toBeUndefined();
    expect(await screenTarget(server, url, headers.cookie)).toBeDefined();

    const used = () => [
      standIn.asked.length,
      ...Object.entries(standIn.pieces).flatMap(([piece, times]) =>
        piece.startsWith("pilot") ? times.length : [],
      ),
    ];
    const before = used();
    await signInByHand(hand, "hand");
    await hand.press("F9");
    await vi.waitFor(async () => expect((await mail("hand")).keys).toBe(1), 10_000);
    expect(await call("computer/preview", { botId, runId })).toEqual({ image: null });
    expect(used()).toEqual(before);
    const log = docker("logs", pilot());

    await giveBack(runId);
    await vi.waitFor(() => expect(hand.closed()).toBe(true), 10_000);
    expect(await screenTarget(server, url)).toBeUndefined();
    await expect(openHand(target)).rejects.toThrow();
    await answer(runId, draft, true);
    const { status, said } = await ended(runId);
    const { receipt, ...found } = await mail("hand");
    expect([status, found]).toEqual([
      "completed",
      expect.objectContaining({
        logins: [true],
        codes: [true],
        sent: [{ to: "paola@posta.example", text: TEXT }],
        keys: 1,
      }),
    ]);
    expect(said).toContain(receipt);
    await nowhere([PASSWORD, CODE], log);

    expect(await known()).toContain(BY_HAND);
    const again = await byHand("hand");
    await answer(again.runId, [pilotCardTexts.job, BY_HAND], true);
    await answer(again.runId, draft, true);
    expect((await ended(again.runId)).said).toContain(receipt);
    await leave();
    const last = await byHand("hand");
    await answer(last.runId, [pilotCardTexts.job, BY_HAND], true);
    await turn(last.runId);
    await giveBack(last.runId, "skipped");
    expect((await ended(last.runId)).status).toBe("completed");
    expect(await mail("hand")).toMatchObject({ logins: [true], sent: [{}, {}] });
    expect(await known()).not.toContain(BY_HAND);
  }, 300_000);

  it("keeps only the site of the job when the person signs in with another company", async () => {
    await boot();
    for (const visits of [[false], [false, false]]) {
      const { runId } = await byHand("company");
      await answer(runId, [pilotCardTexts.job, BY_HAND], true);
      await turn(runId);
      const { hand } = await takeOver();
      await shown("company", "Accesso");
      await hand.click();
      await signInByHand(hand, "company", "Azienda");
      expect((await mail("company")).company).toEqual(visits);
      await giveBack(runId);
      await answer(runId, draft, true);
      expect((await ended(runId)).status).toBe("completed");
      expect(await known()).toContain(BY_HAND);
      await leave();
    }
    expect((await mail("company")).sent).toHaveLength(2);
  }, 300_000);

  it("never lets out what was stopped before the person had the browser", async () => {
    await boot();
    // The page tries to send while the model still thinks about the next step.
    standIn.pace.answerMs = 6_000;
    const { runId } = await byHand(
      "outbox",
      "apri la scheda D20 e dimmi il codice di ritiro che mostra",
    );
    await answer(runId, [pilotCardTexts.job, BY_HAND], true);
    await turn(runId);
    standIn.pace.answerMs = 0;
    const lines = await call<PilotHistoryEntry[]>("pilot/history", {
      botId: standIn.target.botId,
      runId,
    });
    expect(lines.find(({ action }) => action === "click")?.result).toBe("stopped");
    const { hand } = await takeOver();
    await signInByHand(hand, "outbox");
    await giveBack(runId);
    const { said } = await ended(runId);
    const { receipt } = await mail("outbox");
    expect(said).toContain(receipt);
    await sleep(3_000);
    expect((await mail("outbox")).sent).toEqual([]);
    await leave();
  }, 300_000);

  it("ends after one look when the site still asks", async () => {
    await boot();
    const { runId } = await byHand("still");
    await answer(runId, [pilotCardTexts.job, BY_HAND], true);
    await turn(runId);
    const before = standIn.asked.length;
    await giveBack(runId);
    expect((await ended(runId)).status).toBe("completed");
    // Freefall's questions about a plan repeat the task too: only what asks for a plan is a look.
    const looks = standIn.asked
      .slice(before)
      .filter((prompt) => prompt.includes("on the screen, and nothing else"))
      .map((prompt) => (prompt.includes("Evaluate each question") ? "check" : "plan"));
    expect(looks.filter((look) => look === "plan")).toEqual(["plan"]);
    const cards = (await chat()).messages
      .filter((message) => message.runId === runId)
      .flatMap(({ blocks }) =>
        blocks.flatMap((one) => (one.kind === "ask" ? (one.pilotSignIn ?? []) : [])),
      );
    expect(cards).toEqual([{ site: BY_HAND, again: true }]);
    expect(await mail("still")).toMatchObject({ logins: [], sent: [] });
    expect(await known()).not.toContain(BY_HAND);
  }, 180_000);

  it("closes the browser and keeps nothing when the person's turn is cut off", async () => {
    for (const [job, cut] of Object.entries({
      "hand-stop": () => stop(),
      "hand-late": (runId: string, card: string) => standIn.expire(runId, card),
      "hand-orphan": async (runId: string) => {
        await supervisor.kill();
        await vi.waitFor(() => expect(pilots()).toEqual([]), { timeout: 20_000, interval: 100 });
        await supervisor.start();
        await giveBack(runId);
      },
    })) {
      await boot();
      const { runId } = await byHand(job);
      await answer(runId, [pilotCardTexts.job, BY_HAND], true);
      const card = await turn(runId);
      const { hand } = await takeOver();
      await signInByHand(hand, job);
      await cut(runId, card);
      expect((await ended(runId)).status, job).toBe(
        job === "hand-stop" ? "cancelled" : "completed",
      );
      await vi.waitFor(() => expect([pilots(), hand.closed()]).toEqual([[], true]), 20_000);
      expect((await mail(job)).sent, job).toEqual([]);
      expect(await known(), job).not.toContain(BY_HAND);
    }
  }, 300_000);
});
