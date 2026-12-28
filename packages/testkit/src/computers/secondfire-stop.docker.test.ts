import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import type { AdapterContext, ComputerRef, PageBrowserCommand } from "@secondfire/adapter-kit";
import { DockerSandboxProvider } from "@secondfire/adapters";
import { deferred } from "@secondfire/core/test-async";
import { describe, expect, it, vi } from "vitest";
import { computerReplayContext } from "./computer-replay.js";

const PORT = 8766;
const SITE = `http://localhost:${PORT}`;
const PAGE = `${SITE}/record.html`;

// Each press and key reaches the fixture server, which counts it in the bot's home. In "hold"
// mode the first button's press waits there, so a list of clicks stops between two of them.
// The page keeps a value in the browser's profile and shows it in its title on a later visit.
const page = `<!doctype html><html lang="it"><meta charset="utf-8"><title>Prova locale</title>
<main><button type="button" id="first">Primo</button><button type="button" id="second">Secondo</button></main>
<script>
const post = (path) => { const r = new XMLHttpRequest(); r.open("POST", path, false); r.send(); };
document.querySelector("#first").onclick = () => post("/press");
document.querySelector("#second").onclick = () => post("/second");
document.addEventListener("keydown", () => post("/key"));
const kept = localStorage.getItem("kept");
if (kept) document.title = "Profilo " + kept;
else localStorage.setItem("kept", ["dato", "profilo"].join("-"));
</script></html>`;

const server = `import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
PAGE = ${JSON.stringify(page)}.encode()
mode = "open"
def count(name):
    path = Path(name + ".txt")
    path.write_text(str(int(path.read_text()) + 1 if path.exists() else 1))
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def reply(self, body=b"", kind="text/plain"):
        self.send_response(200); self.send_header("Content-Type", kind); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        self.reply(PAGE, "text/html")
    def do_POST(self):
        global mode
        if self.path.startswith("/mode/"):
            mode = self.path[6:]
        elif self.path in ("/press", "/second", "/key"):
            count(self.path[1:])
            if self.path == "/press" and mode == "hold":
                time.sleep(6)
        self.reply()
ThreadingHTTPServer(("127.0.0.1", ${PORT}), Handler).serve_forever()
`;

// Takes every process the computer allows, and every one that frees up.
const filler = `import os, time
while True:
    try:
        if os.fork() == 0:
            time.sleep(600)
            os._exit(0)
    except OSError:
        time.sleep(0.01)
`;

type Method = (this: unknown, ...args: unknown[]) => Promise<unknown>;
// The supervisor's own Docker client, so a test can hold one of its calls.
const Dockerode = createRequire(
  new URL("../../../../infra/sandboxes/supervisor/package.json", import.meta.url),
)("dockerode") as {
  new (): {
    getContainer(id: string): {
      restart(options: { t: number }): Promise<unknown>;
      start(): Promise<unknown>;
      stop(options: { t: number }): Promise<unknown>;
      inspect(): Promise<{
        Id: string;
        State: { Running: boolean };
        NetworkSettings: { Networks: Record<string, unknown> };
      }>;
    };
  };
  prototype: Record<string, Method>;
  Container: { prototype: Record<string, Method> };
  Exec: { prototype: Record<string, Method> };
};
const { Container, Exec } = Dockerode;

/**
 * Holds the supervisor's next Docker call of `method` that matches, until released. With
 * `sent`, Docker gets the call at once and only its answer waits.
 */
function hold(
  prototype: Record<string, Method>,
  method: string,
  matches: (self: unknown, args: unknown[]) => boolean,
  sent = false,
) {
  const original = prototype[method] as Method;
  const arrived = deferred();
  const released = deferred();
  prototype[method] = function (...args) {
    if (!matches(this, args)) return original.apply(this, args);
    prototype[method] = original;
    arrived.resolve();
    if (!sent) return released.promise.then(() => original.apply(this, args));
    const answer = original.apply(this, args);
    return released.promise.then(() => answer);
  };
  return {
    arrived: arrived.promise,
    release: () => released.resolve(),
    restore: () => (prototype[method] = original),
  };
}

/** Holds the launch of the supervisor's next command whose options match, until released. */
function holdLaunch(matches: (options: unknown) => boolean, sent = false) {
  const create = Container.prototype.exec as Method;
  const marked = new Set<string>();
  Container.prototype.exec = async function (...args) {
    const exec = (await create.apply(this, args)) as { id: string };
    if (matches(args[0])) marked.add(exec.id);
    return exec;
  };
  const launch = hold(
    Exec.prototype,
    "start",
    (self) => marked.has((self as { id: string }).id),
    sent,
  );
  return {
    ...launch,
    restore: () => {
      Container.prototype.exec = create;
      launch.restore();
    },
  };
}

/** Holds Docker's creation of the supervisor's next command whose options match. */
const holdCreate = (matches: (options: string) => boolean) =>
  hold(Container.prototype, "exec", (_, args) => matches(JSON.stringify(args[0])));

/** Docker cannot launch the shutdown inside the computer, every time it is asked. */
function refuseShutdown() {
  const original = Container.prototype.exec as Method;
  Container.prototype.exec = function (...args) {
    if (!JSON.stringify(args[0]).includes("kill -TERM 1")) return original.apply(this, args);
    return Promise.reject(new Error("Docker could not launch the command"));
  };
  return { restore: () => (Container.prototype.exec = original) };
}

/** A supervisor process of its own: a new one knows nothing of what an earlier one saw. */
async function startSupervisor() {
  vi.resetModules();
  const { supervisorApp } = await import("@rakazo/sandbox-supervisor");
  const listener = serve({ fetch: supervisorApp.fetch, hostname: "127.0.0.1", port: 0 }) as Server;
  if (!listener.listening) await new Promise((resolve) => listener.once("listening", resolve));
  const sandbox = new DockerSandboxProvider(
    `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
    process.env.SANDBOX_SUPERVISOR_TOKEN ?? "",
  );
  const close = async () => {
    listener.closeAllConnections();
    await new Promise((resolve) => listener.close(resolve));
  };
  return { sandbox, close };
}

describe.skipIf(process.env.RUN_COMPUTER_REPLAY_DOCKER !== "1")(
  "Pilot Stop on the real computer image and supervisor",
  () => {
    it("turns the computer off mid-work and keeps every later request of the run away from it", async () => {
      if (!process.env.DATA_DIR || !process.env.SANDBOX_SUPERVISOR_TOKEN) {
        throw new Error(
          "Run through the computer-replay CLI to create an isolated supervisor environment",
        );
      }
      const first = await startSupervisor();
      const supervisors = [first];
      const botId = `stop-${randomUUID()}`;
      const base: AdapterContext = {
        ...computerReplayContext(),
        botId,
        signal: AbortSignal.timeout(500_000),
      };
      const homePath = path.join(process.env.DATA_DIR, "homes", botId);
      await mkdir(homePath, { recursive: true });
      let computer: ComputerRef | undefined;
      const holds: Array<{ restore(): void }> = [];
      try {
        computer = await first.sandbox.provision({ botId, homePath }, base);
        await first.sandbox.prepare(computer, base);
        const ref = computer;
        const command = async (
          command: string,
          context = base,
          sandbox: DockerSandboxProvider = first.sandbox,
        ) => {
          let code: number | undefined;
          let stderr = "";
          for await (const event of sandbox.execute(
            ref,
            { argv: ["bash", "-c", command] },
            context,
          )) {
            if (event.type === "exit") code = event.code;
            if (event.type === "stderr") stderr += event.data;
          }
          return { code, stderr };
        };
        const run = async (line: string) => {
          const { code, stderr } = await command(line);
          expect(code, stderr.slice(0, 1000)).toBe(0);
        };
        const post = (route: string) =>
          run(
            `python3 -c 'import urllib.request; urllib.request.urlopen(urllib.request.Request("${SITE}${route}", method="POST"), timeout=10).read()'`,
          );
        const counted = async (name: string) =>
          Number(
            new TextDecoder().decode(
              await first.sandbox.readFile(ref, `${name}.txt`, base).catch(() => new Uint8Array()),
            ) || 0,
          );
        const browse = (
          sandbox: DockerSandboxProvider,
          request: PageBrowserCommand,
          context: AdapterContext,
          target = ref,
        ) => sandbox.pageBrowser(target, request, context) as Promise<Record<string, unknown>>;
        const bootOf = async (sandbox: DockerSandboxProvider) =>
          (await browse(sandbox, { command: "freefall_boot" }, base)).boot as string;
        const stop = (sandbox: DockerSandboxProvider, start: string, target = ref) =>
          browse(sandbox, { command: "freefall_stop", boot: start }, base, target);
        const forceStop = (sandbox: DockerSandboxProvider, start: string) =>
          browse(sandbox, { command: "freefall_stop", boot: start, force: true }, base);

        await first.sandbox.writeFile(
          ref,
          { path: "stop_fixture.py", content: new TextEncoder().encode(server) },
          base,
        );
        await first.sandbox.writeFile(
          ref,
          { path: "kept.txt", content: new TextEncoder().encode("kept") },
          base,
        );
        await run("setsid -f python3 stop_fixture.py > stop-fixture.log 2>&1 < /dev/null");
        await vi.waitFor(() => post("/mode/open"), { timeout: 10_000, interval: 250 });

        // A Pilot run names the start of the computer it began on.
        const boot = await bootOf(first.sandbox);
        expect(boot).toEqual(expect.any(String));
        const pilot: AdapterContext = {
          ...base,
          runId: "pilot-run",
          screenLeaseId: "pilot-run:1",
          pilotBoot: boot,
        };
        await browse(first.sandbox, { command: "navigate", url: PAGE }, pilot);
        // The page's value reaches the browser's profile on disk before Stop.
        await vi.waitFor(() => run('grep -rqa dato-profilo "$HOME"'), {
          timeout: 30_000,
          interval: 1_000,
        });
        const snapshot = await browse(first.sandbox, { command: "snapshot" }, pilot);
        const refOf = (name: string) => {
          const found = (snapshot.elements as Array<{ ref: string; name: string }>).find(
            (element) => element.name === name,
          );
          expect(found, JSON.stringify(snapshot)).toBeDefined();
          return found?.ref ?? "";
        };
        const clicks: PageBrowserCommand = {
          command: "act",
          actions: [
            { kind: "click", ref: refOf("Primo") },
            { kind: "click", ref: refOf("Secondo") },
          ],
        };
        // Before Stop the whole list runs, and a key from the computer's control reaches the page.
        await browse(first.sandbox, clicks, pilot);
        expect([await counted("press"), await counted("second")]).toEqual([1, 1]);
        await first.sandbox.act(ref, { actions: [{ kind: "key", key: "a" }] }, pilot);
        await vi.waitFor(async () => expect(await counted("key")).toBe(1), { timeout: 10_000 });

        // A list of clicks waits on its first click, and a key waits in the computer's control.
        await post("/mode/hold");
        const list = browse(first.sandbox, clicks, pilot).catch((error: unknown) => error);
        await vi.waitFor(async () => expect(await counted("press")).toBe(2), { timeout: 20_000 });
        const waiting = first.sandbox
          .act(
            ref,
            {
              actions: [
                { kind: "wait", ms: 8_000 },
                { kind: "key", key: "a" },
              ],
            },
            pilot,
          )
          .catch((error: unknown) => error);
        await new Promise((resolve) => setTimeout(resolve, 1_000));

        // Stop from a supervisor that restarted since and never saw the run.
        const restarted = await startSupervisor();
        supervisors.push(restarted);
        expect(await stop(restarted.sandbox, boot)).toEqual({ ok: true, stopped: true });
        await list;
        await waiting;

        // Restarted again after Stop: the run's late requests still never reach the computer.
        const later = await startSupervisor();
        supervisors.push(later);
        await expect(browse(later.sandbox, { command: "snapshot" }, pilot)).rejects.toThrow("409");
        // A resumed Pilot run never starts the computer again: its start ended with Stop.
        await expect(later.sandbox.provision({ botId, homePath }, pilot)).rejects.toThrow(
          "pilot_computer_stopped",
        );
        expect(await browse(later.sandbox, { command: "freefall_boot" }, base)).toEqual({
          ok: false,
        });
        // New work starts the computer again; the stopped run's start is not this one.
        await later.sandbox.provision({ botId, homePath }, base);
        const next = await bootOf(later.sandbox);
        expect(next).not.toBe(boot);
        for (const sandbox of [first.sandbox, later.sandbox]) {
          await expect(browse(sandbox, { command: "snapshot" }, pilot)).rejects.toThrow("409");
          await expect(
            sandbox.act(ref, { actions: [{ kind: "key", key: "a" }] }, pilot),
          ).rejects.toThrow("409");
        }
        // Work that is not this run's is untouched, and the home kept its files.
        const kept = await later.sandbox.readFile(ref, "kept.txt", base);
        expect(new TextDecoder().decode(kept)).toBe("kept");
        await new Promise((resolve) => setTimeout(resolve, 9_000));
        expect([await counted("press"), await counted("second"), await counted("key")]).toEqual([
          2, 1, 1,
        ]);
        // The same Stop again is proven by the new start, which keeps running; another bot's
        // Stop never turns this computer off.
        expect(await stop(later.sandbox, boot)).toEqual({ ok: true, stopped: true });
        const other = { ...ref, botId: `other-${botId}` };
        expect(await stop(later.sandbox, next, other)).toEqual({ ok: false });
        expect(await bootOf(later.sandbox)).toBe(next);
        const fresh = { ...pilot, runId: "next-run", screenLeaseId: "next-run:2", pilotBoot: next };
        const reached = await later.sandbox.readFile(ref, "kept.txt", fresh);
        expect(new TextDecoder().decode(reached)).toBe("kept");
        // The browser's profile kept what the page wrote before Stop. The page's server ended
        // with the computer, so it starts again first.
        await run("setsid -f python3 stop_fixture.py > stop-fixture.log 2>&1 < /dev/null");
        await vi.waitFor(() => post("/mode/open"), { timeout: 10_000, interval: 250 });
        await browse(later.sandbox, { command: "navigate", url: PAGE }, fresh);
        await vi.waitFor(
          async () =>
            expect((await browse(later.sandbox, { command: "snapshot" }, fresh)).title).toBe(
              "Profilo dato-profilo",
            ),
          { timeout: 10_000, interval: 500 },
        );

        // Docker creates a command of this start only after Stop turned the computer off and
        // it started again, the same container: the start guard refuses it on the new start.
        // Stop comes from another supervisor, so the command's request stays open meanwhile.
        const docker = new Dockerode().getContainer(ref.id);
        const late = holdCreate((options) => options.includes("late-command"));
        holds.push(late);
        const lateCommand = command("echo late-command > late.txt", fresh, later.sandbox);
        await late.arrived;
        expect(await stop(first.sandbox, next)).toEqual({ ok: true, stopped: true });
        await docker.start();
        const third = await bootOf(later.sandbox);
        expect(third).not.toBe(next);
        late.release();
        expect((await lateCommand).code).toBe(125);
        const absent = await later.sandbox.readFile(ref, "late.txt", base).then(
          () => "written",
          () => "absent",
        );
        expect(absent).toBe("absent");

        // A Pilot run's actions reach the desktop only as a command behind the start guard,
        // never through the computer's control service, which answers every start alike.
        const acts = holdCreate((options) => options.includes("subprocess.run"));
        holds.push(acts);
        const lateAct = later.sandbox
          .act(ref, { actions: [{ kind: "key", key: "a" }] }, { ...fresh, pilotBoot: third })
          .catch((error: unknown) => error);
        await acts.arrived;
        expect(await stop(first.sandbox, third)).toEqual({ ok: true, stopped: true });
        await docker.start();
        const fourth = await bootOf(later.sandbox);
        expect(fourth).not.toBe(third);
        acts.release();
        expect(await lateAct).toBeInstanceOf(Error);
        expect(await bootOf(later.sandbox)).toBe(fourth);

        // A Pilot run that resumes on its start sets the computer up only on that start: the
        // computer started again while Docker created the setup, which is refused.
        const aliases = holdCreate((options) => options.includes("workspace-home"));
        holds.push(aliases);
        const resumed = { ...fresh, pilotBoot: fourth };
        const reopen = later.sandbox.provision({ botId, homePath }, resumed).then(
          () => "set up",
          (error: unknown) => String(error),
        );
        await aliases.arrived;
        await docker.restart({ t: 2 });
        const fifthStart = await bootOf(later.sandbox);
        expect(fifthStart).not.toBe(fourth);
        aliases.release();
        expect(await reopen).toContain("pilot_computer_stopped");
        expect(await bootOf(later.sandbox)).toBe(fifthStart);

        // A request holding the bot loses Docker's answer to its first read: Stop still answers
        // in time, and the next request gets the bot once that read gave up.
        const listing = hold(Dockerode.prototype, "listContainers", (_, args) =>
          JSON.stringify(args[0]).includes(`rakazo.botId=${botId}`),
        );
        holds.push(listing);
        let gaveUp = false;
        const stuck = later.sandbox.provision({ botId, homePath }, base).then(
          () => "provisioned",
          (error: unknown) => {
            gaveUp = true;
            return String(error);
          },
        );
        await listing.arrived;
        // Stop answers before the request holding the bot gives up on its read.
        expect(await stop(later.sandbox, fifthStart)).toEqual({ ok: false });
        expect(gaveUp).toBe(false);
        expect(await stuck).toContain("Docker did not answer in time");
        listing.restore();
        await later.sandbox.provision({ botId, homePath }, base);
        expect(await bootOf(later.sandbox)).toBe(fifthStart);

        // A command whose output nobody reads to the end holds nothing: Stop closes its output
        // as it turns the computer off, since Docker reports the start ended only after that.
        const reader = { ...fresh, runId: "reader-run", screenLeaseId: "reader-run:4" };
        const output = later.sandbox
          .execute(
            ref,
            { argv: ["bash", "-c", "yes unread-output | head -c 50000000"] },
            { ...reader, pilotBoot: fifthStart },
          )
          [Symbol.asyncIterator]();
        await output.next();
        expect(await stop(later.sandbox, fifthStart)).toEqual({ ok: true, stopped: true });
        await later.sandbox.provision({ botId, homePath }, base);
        await output.return?.(undefined);
        const fifth = await bootOf(later.sandbox);
        expect(fifth).not.toBe(fifthStart);

        // Docker runs Stop but its answer never comes: the computer's start ending is the proof.
        const unanswered = holdLaunch(
          (options) => JSON.stringify(options).includes("kill -TERM 1"),
          true,
        );
        holds.push(unanswered);
        expect(await stop(later.sandbox, fifth)).toEqual({ ok: true, stopped: true });
        unanswered.release();
        unanswered.restore();
        await later.sandbox.provision({ botId, homePath }, base);
        const sixth = await bootOf(later.sandbox);
        expect(sixth).not.toBe(fifth);

        // Docker never gets Stop: it stays unconfirmed. Restarting the same container, as an
        // operator does, ends that start with its files kept; Docker launching that Stop late
        // never reaches the new start, and the same Stop again finds its start ended.
        const lost = holdLaunch((options) => JSON.stringify(options).includes("kill -TERM 1"));
        holds.push(lost);
        expect(await stop(later.sandbox, sixth)).toEqual({ ok: false });
        await new Dockerode().getContainer(ref.id).restart({ t: 2 });
        const seventh = await bootOf(later.sandbox);
        expect(seventh).not.toBe(sixth);
        lost.release();
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        lost.restore();
        expect(await bootOf(later.sandbox)).toBe(seventh);
        expect(await stop(later.sandbox, sixth)).toEqual({ ok: true, stopped: true });
        expect(await bootOf(later.sandbox)).toBe(seventh);
        // Docker creates the shutdown only after the same container started again: the start
        // guard refuses it there, and the new start keeps running.
        const lateStop = holdCreate((options) => options.includes("kill -TERM 1"));
        holds.push(lateStop);
        const stopping = stop(later.sandbox, seventh);
        await lateStop.arrived;
        await docker.restart({ t: 2 });
        const eighth = await bootOf(later.sandbox);
        lateStop.release();
        expect(await stopping).toEqual({ ok: true, stopped: true });
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        expect(await bootOf(later.sandbox)).toBe(eighth);
        expect(new TextDecoder().decode(await later.sandbox.readFile(ref, "kept.txt", base))).toBe(
          "kept",
        );

        // The first start after a confirmed Stop is the same container as it is, even with the
        // owner's time zone changed meanwhile: a file outside the home is still there.
        await run("echo temporary > /tmp/pilot-temporary.txt");
        expect(await stop(later.sandbox, eighth)).toEqual({ ok: true, stopped: true });
        const asItIs = { ...base, pilotKeep: `${ref.id} ${eighth}` };
        const settings = { botId, homePath, timezone: "Pacific/Auckland" };
        expect((await later.sandbox.provision(settings, asItIs)).id).toBe(ref.id);
        expect((await command("test -f /tmp/pilot-temporary.txt", base, later.sandbox)).code).toBe(
          0,
        );
        // A container that is no longer there is never replaced by a new one in its place.
        const gone = { ...base, pilotKeep: `${"0".repeat(64)} ${eighth}` };
        await expect(later.sandbox.provision(settings, gone)).rejects.toThrow(
          "pilot_computer_gone",
        );
        expect((await command("test -f /tmp/pilot-temporary.txt", base, later.sandbox)).code).toBe(
          0,
        );

        // A late request naming the start before the last Stop changes nothing, even with
        // another time zone: it is refused with the start the container is on, which stays off.
        const second = await bootOf(later.sandbox);
        await run("echo second > /tmp/pilot-second.txt");
        expect(await stop(later.sandbox, second)).toEqual({ ok: true, stopped: true });
        const oldPair = { ...base, pilotKeep: `${ref.id} ${eighth}` };
        await expect(later.sandbox.provision(settings, oldPair)).rejects.toThrow(
          `"boot":"${second}"`,
        );
        const off = await docker.inspect();
        expect([off.Id, off.State.Running]).toEqual([ref.id, false]);
        const asked = { ...base, pilotKeep: `${ref.id} ${second}` };
        expect((await later.sandbox.provision(settings, asked)).id).toBe(ref.id);
        expect((await command("test -f /tmp/pilot-second.txt", base, later.sandbox)).code).toBe(0);
        // Started outside the admission since, then turned off the usual way: the pair is
        // refused with that start, and the usual start works instead of a refusal for good.
        await docker.restart({ t: 2 });
        const outside = await bootOf(later.sandbox);
        await docker.stop({ t: 2 });
        await expect(later.sandbox.provision(settings, asked)).rejects.toThrow(
          `"boot":"${outside}"`,
        );
        expect((await later.sandbox.provision({ botId, homePath }, base)).id).toBe(ref.id);
        expect((await command("test -f /tmp/pilot-second.txt", base, later.sandbox)).code).toBe(0);

        // In a computer with no process left Docker may fail to launch the shutdown, though it
        // sometimes manages to, so here it never does: Stop stays unconfirmed. Restart turns the
        // computer off from outside: the same container, files and network come back.
        const full = await bootOf(later.sandbox);
        const networks = Object.keys((await docker.inspect()).NetworkSettings.Networks);
        await later.sandbox.writeFile(
          ref,
          { path: "fill.py", content: new TextEncoder().encode(filler) },
          base,
        );
        await run("setsid -f python3 fill.py > /dev/null 2>&1 < /dev/null");
        await vi.waitFor(
          async () =>
            expect(
              await command("true", base, later.sandbox).then(
                ({ code }) => code,
                () => "refused",
              ),
            ).not.toBe(0),
          { timeout: 60_000, interval: 1_000 },
        );
        const refused = refuseShutdown();
        holds.push(refused);
        expect(await stop(later.sandbox, full)).toEqual({ ok: false });
        expect(await bootOf(later.sandbox)).toBe(full);
        expect(await forceStop(later.sandbox, full)).toEqual({ ok: true, stopped: true });
        refused.restore();
        const emptied = { ...base, pilotKeep: `${ref.id} ${full}` };
        const moved = { ...settings, timezone: "Europe/Rome" };
        expect((await later.sandbox.provision(moved, emptied)).id).toBe(ref.id);
        expect((await command("test -f /tmp/pilot-second.txt", base, later.sandbox)).code).toBe(0);
        expect(new TextDecoder().decode(await later.sandbox.readFile(ref, "kept.txt", base))).toBe(
          "kept",
        );
        expect(Object.keys((await docker.inspect()).NetworkSettings.Networks)).toEqual(networks);
      } finally {
        for (const held of holds) held.restore();
        try {
          if (computer)
            await first.sandbox.destroy(computer, { ...base, signal: AbortSignal.timeout(30_000) });
        } finally {
          for (const supervisor of supervisors) await supervisor.close();
        }
      }
    }, 540_000);
  },
);
