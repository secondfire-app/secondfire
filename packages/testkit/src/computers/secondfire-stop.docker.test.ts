import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import type { AdapterContext, ComputerRef, PageBrowserCommand } from "@rakazo/adapter-kit";
import { DockerSandboxProvider } from "@rakazo/adapters";
import { describe, expect, it, vi } from "vitest";
import { computerReplayContext } from "./computer-replay.js";

const PORT = 8766;
const SITE = `http://localhost:${PORT}`;
const PAGE = `${SITE}/record.html`;
const COMPANY = "Officina Luna";
const LABEL = "Apri scheda D14";

// The record fixture of the Freefall image test. Each press reaches the server, which can
// hold the click (a gesture under way) or the page itself (the helper still preparing).
const page = `<!doctype html><html lang="it"><meta charset="utf-8"><title>Prova locale di Secondfire</title>
<main data-secondfire-company="${COMPANY}"><h1>${COMPANY}</h1><p>Documento di prova D14</p>
<button type="button" aria-controls="record" aria-expanded="false" data-secondfire-document="D14">${LABEL}</button>
<section id="record" data-secondfire-record="D14" hidden><h2>D14</h2><p>Tre scatole blu</p></section></main>
<script>
const trigger = document.querySelector("button"), section = document.querySelector("section");
const post = (path) => { const r = new XMLHttpRequest(); r.open("POST", path, false); r.send(); return r.responseText; };
trigger.onclick = () => { post("/press"); section.hidden = !section.hidden; trigger.setAttribute("aria-expanded", String(!section.hidden)); };
setInterval(() => post("/busy"), 100);
</script></html>`;

const server = `import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
PAGE = ${JSON.stringify(page)}.encode()
mode = "open"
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
        elif self.path == "/press":
            count = Path("presses.txt")
            count.write_text(str(int(count.read_text()) + 1 if count.exists() else 1))
            if mode == "hold":
                time.sleep(4)
        elif self.path == "/busy" and mode == "busy":
            Path("busy.txt").write_text("1")
            time.sleep(3)
        self.reply()
ThreadingHTTPServer(("127.0.0.1", ${PORT}), Handler).serve_forever()
`;

describe.skipIf(process.env.RUN_COMPUTER_REPLAY_DOCKER !== "1")(
  "Pilot Stop on the real computer image and supervisor",
  () => {
    it("refuses every click after Stop and reports one already under way", async () => {
      if (!process.env.DATA_DIR || !process.env.SANDBOX_SUPERVISOR_TOKEN) {
        throw new Error(
          "Run through the computer-replay CLI to create an isolated supervisor environment",
        );
      }
      const { supervisorApp } = await import("@rakazo/sandbox-supervisor");
      const listener = serve({
        fetch: supervisorApp.fetch,
        hostname: "127.0.0.1",
        port: 0,
      }) as Server;
      if (!listener.listening) await new Promise((resolve) => listener.once("listening", resolve));
      const sandbox = new DockerSandboxProvider(
        `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
        process.env.SANDBOX_SUPERVISOR_TOKEN,
      );
      const botId = `stop-${randomUUID()}`;
      const base: AdapterContext = {
        ...computerReplayContext(),
        botId,
        signal: AbortSignal.timeout(280_000),
      };
      const homePath = path.join(process.env.DATA_DIR, "homes", botId);
      await mkdir(homePath, { recursive: true });
      let computer: ComputerRef | undefined;
      try {
        computer = await sandbox.provision({ botId, homePath }, base);
        await sandbox.prepare(computer, base);
        const ref = computer;
        const run = async (command: string) => {
          let code: number | undefined;
          let stderr = "";
          for await (const event of sandbox.execute(ref, { argv: ["bash", "-c", command] }, base)) {
            if (event.type === "exit") code = event.code;
            if (event.type === "stderr") stderr += event.data;
          }
          expect(code, stderr.slice(0, 1000)).toBe(0);
        };
        const post = (route: string) =>
          run(
            `python3 -c 'import urllib.request; urllib.request.urlopen(urllib.request.Request("${SITE}${route}", method="POST"), timeout=10).read()'`,
          );
        const presses = async () =>
          Number(
            new TextDecoder().decode(
              await sandbox.readFile(ref, "presses.txt", base).catch(() => new Uint8Array()),
            ) || 0,
          );
        await sandbox.writeFile(
          ref,
          { path: "stop_fixture.py", content: new TextEncoder().encode(server) },
          base,
        );
        await run("setsid -f python3 stop_fixture.py > stop-fixture.log 2>&1 < /dev/null");
        await vi.waitFor(() => post("/mode/open"), { timeout: 10_000, interval: 250 });

        const session = (runId: string, fence: number): AdapterContext => ({
          ...base,
          runId,
          screenLeaseId: `${runId}:${fence}`,
        });
        const browse = (request: PageBrowserCommand, context: AdapterContext) =>
          sandbox.pageBrowser(ref, request, context) as Promise<Record<string, unknown>>;
        const stop = (context: AdapterContext, settleMs?: number) =>
          browse({ command: "freefall_stop", ...(settleMs && { settleMs }) }, context);
        // Load the page, read the button and get Freefall's proposal for it.
        const prepare = async (context: AdapterContext) => {
          await browse({ command: "navigate", url: PAGE }, context);
          const snapshot = await browse({ command: "snapshot" }, context);
          const button = (snapshot.elements as Array<{ ref: string; name: string }>).find(
            (element) => element.name === LABEL,
          );
          expect(button, JSON.stringify(snapshot)).toBeDefined();
          const args = { ref: button?.ref ?? "", site: SITE, company: COMPANY, label: LABEL };
          const preview = await browse(
            { command: "freefall", permission: "preview", ...args },
            context,
          );
          expect(preview, JSON.stringify(preview)).toMatchObject({ ok: true });
          const proposal = preview.proposal as Record<string, unknown>;
          return {
            command: "freefall",
            permission: "once",
            ...args,
            proposal: { ...proposal, expiresAt: Date.now() + 55_000 },
          } as PageBrowserCommand;
        };

        // The first opening goes through, with its go from the supervisor.
        const first = session("stop-run", 1);
        expect(await browse(await prepare(first), first)).toEqual({
          ok: true,
          completed: 1,
          verified: true,
        });
        expect(await presses()).toBe(1);

        // Stop: the next opening, already approved, never reaches the page.
        const next = await prepare(first);
        const stopped = await stop(first);
        expect(stopped).toMatchObject({ ok: true, stopped: true, started: false, pending: 0 });
        expect(await browse(next, first)).toMatchObject({
          ok: false,
          stopped: true,
          uncertain: false,
        });
        await expect(browse({ command: "snapshot" }, first)).rejects.toThrow("409");
        expect(await presses()).toBe(1);
        // Stop again: the same supervisor process, nothing left running.
        expect(await stop(first, 1_000)).toEqual(stopped);

        // A new session works, and Stop during its click reports the click as started.
        const second = session("next-run", 2);
        const held = await prepare(second);
        await post("/mode/hold");
        const clicking = browse(held, second);
        await vi.waitFor(async () => expect(await presses()).toBe(2), { timeout: 20_000 });
        expect(await stop(second)).toMatchObject({ ok: true, started: true });
        expect(await clicking).toMatchObject({ ok: false, stopped: true, uncertain: true });
        expect(await stop(second, 5_000)).toMatchObject({ started: true, pending: 0 });

        // The connection drops while the helper still prepares: no click follows.
        await post("/mode/open");
        const third = session("lost-run", 3);
        const lost = await prepare(third);
        await post("/mode/busy");
        const connection = new AbortController();
        const dropped = browse(lost, { ...third, signal: connection.signal });
        await vi.waitFor(() => sandbox.readFile(ref, "busy.txt", base), { timeout: 10_000 });
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        connection.abort();
        await expect(dropped).rejects.toThrow();
        await post("/mode/open");
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        expect(await presses()).toBe(2);
      } finally {
        try {
          if (computer)
            await sandbox.destroy(computer, { ...base, signal: AbortSignal.timeout(30_000) });
        } finally {
          listener.closeAllConnections();
          await new Promise((resolve) => listener.close(resolve));
        }
      }
    }, 300_000);
  },
);
