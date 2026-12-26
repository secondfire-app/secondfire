import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "@hono/node-server";
import type {
  ComputerStatus,
  MessageBlock,
  PilotHistoryEntry,
  PilotStop,
  RunsListOutput,
  ThreadSnapshot,
} from "@rakazo/contracts";
import { encodeLoginSecret, pilotCardTexts } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startPostgres } from "../cli/postgres.js";
import type { Job } from "../pilot/jobs.js";
import { request, wrong } from "../pilot/jobs.js";
import { openSite, startThere, stateThere } from "../pilot/measure.js";
import { prepareStandIn } from "../pilot/stand-in-env.js";
import { rpc } from "../screenshots/ios-screenshot-seed.js";

type Card = Extract<MessageBlock, { kind: "ask" }>;
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

const MAIL = "https://localhost:8792";
const PASSWORD = "Invented/word + 7 keys";
type MailState = { logins: boolean[]; sent: Array<Record<string, string>>; receipt: string };

/** Mail with a sign-in, on the computer, and a certificate that only this computer's browser trusts. */
async function openMail(computer: string, dataDir: string) {
  const [key, folder] = [randomUUID(), await mkdtemp(path.join(dataDir, "mail-"))];
  const file = (name: string) => path.join(folder, name);
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost"],
      ...["-addext", "subjectAltName=DNS:localhost", "-keyout", file("key"), "-out", file("cert")],
    ],
    { stdio: "pipe" },
  );
  const [secret, certificate] = [
    await readFile(file("key"), "utf8"),
    await readFile(file("cert"), "utf8"),
  ];
  await writeFile(file("mail.pem"), secret + certificate, { mode: 0o644 });
  const bytes = certificate.replace(/-----[^-]+-----|\s/g, "");
  await writeFile(file("invented-mail.json"), JSON.stringify({ CACertificates: [bytes] }), {
    mode: 0o644,
  });
  docker("cp", file("mail.pem"), `${computer}:/tmp/mail.pem`);
  for (const place of ["/etc/opt/chrome", "/etc/chromium"])
    docker("cp", file("invented-mail.json"), `${computer}:${place}/policies/managed/`);
  const there = ["docker", "exec", "-i", computer];
  await startThere(there, "./mail.py", [8792, key, PASSWORD, "/tmp/mail.pem"], {
    url: `${MAIL}/ready/state`,
    key,
  });
  return (job: string) => stateThere<MailState>(there, `${MAIL}/${job}/state`, key);
}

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

/**
 * The whole way of a Pilot job, with only the model and the site invented: product, database,
 * supervisor, the computer's image with its screen and browser, and the packaged Freefall.
 */
describe.skipIf(process.env.RUN_PILOT_COMPUTER_DOCKER !== "1")("Pilot on the real computer", () => {
  let computer = "";
  let site: Awaited<ReturnType<typeof openSite>>;
  let mail: Awaited<ReturnType<typeof openMail>>;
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
      RAKAZO_COMPUTER_IMAGE: "rakazo/computer:local",
      SANDBOX_SCREEN_NETWORK: "published",
      SANDBOX_SCREEN_HOST: "127.0.0.1",
      SANDBOX_CONTROL_VIA_LOOPBACK: "true",
    });
    const { supervisorApp } = await import("@rakazo/sandbox-supervisor");
    const listener = serve({ fetch: supervisorApp.fetch, hostname: "127.0.0.1", port: 0 });
    if (!listener.listening) await new Promise((done) => listener.once("listening", () => done(0)));
    closing.push(() => (listener as Server).closeAllConnections());
    const { openStandIn } = await import("../pilot/stand-in.js");
    standIn = await openStandIn(database.getConnectionUri(), {
      engine,
      answerMs: 0,
      supervisor: `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
      token: process.env.SANDBOX_SUPERVISOR_TOKEN!,
      dataDir,
    });
    closing.push(() => standIn.close());
    const { botId } = standIn.target;
    closing.push(() => computer && docker("rm", "--force", computer));
    await call<ComputerStatus>("computer/boot", { botId });
    computer = docker("ps", "--quiet", "--no-trunc", "--filter", `label=rakazo.botId=${botId}`);
    expect(computer).toMatch(/^\w{64}$/);
    site = await openSite(["docker", "exec", "-i", computer]);
    mail = await openMail(computer, dataDir);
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

  const call = <T>(procedure: string, body: object) =>
    rpc<T>(standIn.target.server, standIn.target.headers, procedure, body);
  const chat = () => call<ThreadSnapshot>("threads/get", { botId: standIn.target.botId });
  const send = (text: string) =>
    call<{ runId: string }>("threads/send", { botId: standIn.target.botId, text });

  /** The run's next question, answered when it is the expected one. */
  async function answer(runId: string, expected: string[], yes: boolean, before = async () => {}) {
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
    await before();
    await call("threads/answer", {
      botId: standIn.target.botId,
      runId,
      messageId: id,
      ...(card.approvalEffectId && { approvalEffectId: card.approvalEffectId }),
      answer: yes ? "allow" : "deny",
    });
  }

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
  const signIn = [pilotCardTexts.step, "localhost:8792", pilotCardTexts.login, "Posta di prova"];
  const history = async (runId: string) => {
    const { botId } = standIn.target;
    const lines = await call<PilotHistoryEntry[]>("pilot/history", { botId, runId });
    return lines
      .filter(({ action }) => action === "login" || action === "send")
      .map(({ action, site: where, result, consent }) => [action, where, result, consent]);
  };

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

    // Everywhere the password could be left behind, in the ways a program would write it.
    const forms = [
      PASSWORD,
      encodeURIComponent(PASSWORD),
      new URLSearchParams([["", PASSWORD]]).toString().slice(1),
      JSON.stringify(PASSWORD).slice(1, -1),
      Buffer.from(PASSWORD).toString("base64"),
    ];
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
      log: docker("logs", computer),
    };
    for (const [place, found] of Object.entries(kept))
      for (const form of forms)
        expect(JSON.stringify(found).includes(JSON.stringify(form).slice(1, -1)), place).toBe(
          false,
        );
    // The browser's own files as well: the page kept a copy of what was written in it.
    const search = forms.flatMap((form) => ["-e", form]);
    const files = () => {
      try {
        return docker(
          "exec",
          "--user",
          "0",
          computer,
          "grep",
          "-rlaF",
          ...search,
          "/home",
          "/tmp",
          "/var",
        );
      } catch (error) {
        return (error as { stdout: string }).stdout.trim();
      }
    };
    expect(files()).toBe("");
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
        docker("exec", computer, "python3", "-I", "-c", KILL_HOLD),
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

  /** Everything that says why a wait ended as it did. */
  async function tells(mark: string, runId: string, key: string) {
    const { run, messages } = await chat();
    const effects = await standIn.prisma.externalEffect.findMany({
      where: { runId }, orderBy: { createdAt: "asc" },
      select: { status: true, request: true, result: true, createdAt: true, updatedAt: true },
    });
    const computers = await standIn.prisma.computer.findMany({ select: { state: true, updatedAt: true } });
    const told = JSON.parse(standIn.asked.at(-1) ?? "{}").messages?.at(-1);
    console.log(mark, JSON.stringify({
      now: new Date(), run, refused: standIn.refused, effects, computers, told,
      history: await call("pilot/history", { botId: standIn.target.botId, runId }),
      cards: messages.filter((one) => one.runId === runId).flatMap(({ blocks }) => blocks),
      sent: (await site.state(key).catch((error) => ({ sent: String(error) }))).sent,
    }, null, 1));
  }

  it("WAIT lets out what waited, once", async () => {
    const wait = Number(process.env.PILOT_WAIT_S) * 1000;
    const page = `${site.url}/long/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    await answer(runId, [pilotCardTexts.step, "Apri scheda D14"], true, async () => {
      for (const until = Date.now() + wait; Date.now() < until; ) {
        await sleep(Math.min(30_000, Math.max(0, until - Date.now())));
        console.log("STATE", new Date().toISOString(), docker("inspect", "--format", "{{.State.Running}}", computer));
      }
      await tells("BEFORE", runId, "long");
    });
    const over = await ended(runId).catch((error) => String(error).slice(0, 200));
    await tells("AFTER", runId, "long");
    expect(over).toMatchObject({ status: "completed" });
    expect((await site.state("long")).sent).toHaveLength(1);
  }, 900_000);

  it("IDLE lets nothing out when the computer was turned off for being idle", async () => {
    const page = `${site.url}/idle/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    await answer(runId, [pilotCardTexts.step, "Apri scheda D14"], true, () =>
      vi.waitFor(() => expect(docker("inspect", "--format", "{{.State.Running}}", computer)).toBe("false"), { timeout: 120_000, interval: 1_000 }),
    );
    const over = await ended(runId);
    await tells("AFTER", runId, "idle");
    expect(over.status).toBe("completed");
    await call<ComputerStatus>("computer/boot", { botId: standIn.target.botId });
    expect(docker("exec", computer, "bash", "-c", "cat /tmp/invented-site-got 2>/dev/null || true")).not.toContain("/idle/");
    site = await openSite(["docker", "exec", "-i", computer]);
    await worksAgain("again");
  }, 400_000);

  it("LATE lets nothing out after ten minutes without an answer, and says so", async () => {
    const page = `${site.url}/late/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    await answer(runId, [pilotCardTexts.step, "Apri scheda D14"], true, async () => {
      await sleep(Number(process.env.PILOT_WAIT_S) * 1000);
      await tells("BEFORE", runId, "late");
    }).catch((error) => console.log("LATE answer", String(error).slice(0, 300)));
    const over = await ended(runId).catch((error) => String(error).slice(0, 200));
    await tells("AFTER", runId, "late");
    expect(over).toMatchObject({ status: "completed" });
    await call<ComputerStatus>("computer/boot", { botId: standIn.target.botId });
    expect((await call<PilotHistoryEntry[]>("pilot/history", { botId: standIn.target.botId, runId })).some(({ result }) => result === "expired")).toBe(true);
    site = await openSite(["docker", "exec", "-i", computer]).catch(() => site);
    await worksAgain("later");
  }, 1_200_000);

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
    const { pilotStop } = await call<{ pilotStop?: PilotStop }>("threads/stop", {
      botId: standIn.target.botId,
      stopId: randomUUID(),
    });
    expect(pilotStop).toMatchObject({ state: "stopped" });
    expect(docker("inspect", "--format", "{{.State.Running}}", computer)).toBe("false");
    expect((await ended(runId)).status).toBe("cancelled");
    await sleep(6_000);
    expect(count("pilot act")).toBe(acts);
    expect(docker("inspect", "--format", "{{.State.Running}}", computer)).toBe("false");
  }, 180_000);

  it("lets nothing out at Stop while a request waits, and browses again afterwards", async () => {
    standIn.pace.answerMs = 0;
    await call<ComputerStatus>("computer/boot", { botId: standIn.target.botId });
    site = await openSite(["docker", "exec", "-i", computer]);
    const page = `${site.url}/halted/sends`;
    const { runId } = await send(
      `Nel browser del tuo computer apri ${page} e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, page], true);
    await vi.waitFor(async () => expect((await chat()).run?.status).toBe("waiting_input"), {
      timeout: 60_000,
      interval: 250,
    });
    const { pilotStop } = await call<{ pilotStop?: PilotStop }>("threads/stop", {
      botId: standIn.target.botId,
      stopId: randomUUID(),
    });
    expect(pilotStop).toMatchObject({ state: "stopped" });
    await call<ComputerStatus>("computer/boot", { botId: standIn.target.botId });
    // The site was turned off as well. What it got before that is in its file.
    site = await openSite(["docker", "exec", "-i", computer]);
    await worksAgain("again");
    const got = docker("exec", computer, "cat", "/tmp/invented-site-got");
    expect(got).toContain("/again/");
    expect(got).not.toContain("/halted/");
  }, 300_000);
});
