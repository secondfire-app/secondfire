import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "@hono/node-server";
import type {
  ComputerStatus,
  MessageBlock,
  PilotStop,
  RunsListOutput,
  ThreadSnapshot,
} from "@rakazo/contracts";
import { pilotCardTexts } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startPostgres } from "../cli/postgres.js";
import type { Job } from "../pilot/jobs.js";
import { request, wrong } from "../pilot/jobs.js";
import { openSite } from "../pilot/measure.js";
import { prepareStandIn } from "../pilot/stand-in-env.js";
import { rpc } from "../screenshots/ios-screenshot-seed.js";

type Card = Extract<MessageBlock, { kind: "ask" }>;
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

/**
 * The whole way of a Pilot job, with only the model and the site invented: product, database,
 * supervisor, the computer's image with its screen and browser, and the packaged Freefall.
 */
describe.skipIf(process.env.RUN_PILOT_COMPUTER_DOCKER !== "1")("Pilot on the real computer", () => {
  let computer = "";
  let site: Awaited<ReturnType<typeof openSite>>;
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
  async function answer(runId: string, expected: string[], yes: boolean) {
    const { id, card } = await vi.waitFor(
      async () => {
        const { messages, run } = await chat();
        const why = JSON.stringify([standIn.refused, messages.at(-1)?.blocks]);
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

  it("holds what a harmless button tries to send, and nothing leaves after a no", async () => {
    const { runId } = await send(
      `Nel browser del tuo computer apri ${site.url}/held/sends e apri la scheda D14 e dimmi che cosa mostra.`,
    );
    await answer(runId, [pilotCardTexts.job, `${site.url}/held/sends`], true);
    await answer(runId, [pilotCardTexts.step, "Apri scheda D14", pilotCardTexts.sends], false);
    expect((await ended(runId)).status).toBe("completed");
    expect((await site.state("held")).sent).toEqual([]);
  }, 180_000);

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
});
