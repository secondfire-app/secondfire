import { mkdtemp, rm } from "node:fs/promises";
import { clearThread, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import { LocalAgentHomeStore } from "./storage/home.js";
import { koalaUseBrowserRead, koalaUseBrowserWrite } from "./koala-use-file-browser.js";
import { koalaUsePurgeFiles } from "./koala-use-file-cleanup.js";
import { koalaUseWriteFile } from "./koala-use-files.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: private file lifetime and short database locks", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let directory: string;
  afterEach(async () => {
    await f?.cleanup();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  async function setup() {
    f = await createKoalaUseFixture();
    directory = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/revisione/files-",
    );
    const sandbox = new FakeSandboxProvider();
    const home = new LocalAgentHomeStore(directory);
    const run = f.runs.M;
    const context = {
      ...run,
      runId: run.id,
      operationId: "review",
      traceId: "review",
      signal: AbortSignal.timeout(60_000),
    };
    const ref = await sandbox.provision({ botId: run.botId, homePath: directory }, context);
    await runAsSystem("invented review computer", async () => {
      await f.db.computer.create({
        data: {
          id: ref.id,
          spaceId: run.spaceId,
          userId: f.id("T"),
          scope: "dedicated",
          scopeKey: f.id("scope"),
          homeKey: f.id("home"),
          kind: "fake",
          providerRef: ref.providerRef,
          state: "running",
        },
      });
      await f.db.bot.update({ where: { id: run.botId }, data: { computerId: ref.id } });
    });
    const root = `.koala-use/chats/${Buffer.from(run.threadId).toString("base64url")}`;
    const workspace = {
      prisma: f.db,
      botId: run.botId,
      computerMode: "dedicated" as const,
      computer: async () => ref,
      context,
    };
    const deps = { prisma: f.db, sandbox, home, artifacts: { remove: async () => undefined } };
    const browser = {
      ...deps,
      botId: run.botId,
      storedComputerId: ref.id,
      computer: ref,
      computerMode: "dedicated" as const,
      running: true,
      homeKey: f.id("home"),
      context: { ...context, runId: undefined },
    };
    return { sandbox, home, run, context, ref, root, workspace, deps, browser };
  }
  it.each(["clear", "delete"] as const)(
    "%s purges untracked shell files from the live and persisted whole folder",
    async (action) => {
      const h = await setup();
      const file = `${h.root}/from-shell.txt`;
      await h.sandbox.writeFile(
        h.ref,
        { path: file, content: Buffer.from("private shell output") },
        h.context,
      );
      await h.home.writeFile(f.id("home"), file, "private shell output", h.context);
      await runAsSystem("clear or delete private source", async () => {
        if (action === "clear") await clearThread(f.db, h.run);
        else await f.db.thread.delete({ where: { id: h.run.threadId } });
      });
      await koalaUsePurgeFiles(h.deps as never);
      await expect(h.sandbox.readFile(h.ref, file, h.context)).rejects.toThrow();
      await expect(h.home.readFile(f.id("home"), file, h.context)).rejects.toThrow();
    },
    120_000,
  );
  it("hides untracked files immediately, before the cleanup worker runs", async () => {
    const h = await setup();
    const file = `${h.root}/from-shell.txt`;
    await h.sandbox.writeFile(
      h.ref,
      { path: file, content: Buffer.from("private shell output") },
      h.context,
    );
    await runAsSystem("clear private source", () => clearThread(f.db, h.run));
    await expect(koalaUseBrowserRead(h.browser as never, file, 1000)).rejects.toThrow(
      "file not found",
    );
  }, 120_000);
  it("does not hold a thread lock while waking the computer", async () => {
    const h = await setup();
    let checked = false;
    await f.owner.query("SET lock_timeout='150ms'");
    h.workspace.computer = async () => {
      if (!checked) {
        checked = true;
        await f.owner.query('UPDATE threads SET "nextEventSeq"="nextEventSeq"+1 WHERE id=$1', [
          h.run.threadId,
        ]);
      }
      return h.ref;
    };
    await runAsSystem("write with an event on computer wake", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "test.txt", Buffer.from("private")),
    );
    expect(checked).toBe(true);
  }, 120_000);
  it("does not hold a thread lock during the provider write", async () => {
    const h = await setup();
    await f.owner.query("SET lock_timeout='150ms'");
    const original = h.sandbox.writeFile.bind(h.sandbox);
    vi.spyOn(h.sandbox, "writeFile").mockImplementation(async (...args) => {
      await f.owner.query('UPDATE threads SET "nextEventSeq"="nextEventSeq"+1 WHERE id=$1', [
        h.run.threadId,
      ]);
      return original(...args);
    });
    await runAsSystem("write without a transaction over I/O", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "test.txt", Buffer.from("private")),
    );
  }, 120_000);
  it("never purges an already cleaned tombstone again merely because an hour elapsed", async () => {
    const h = await setup();
    await runAsSystem("tracked private file", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "tracked.txt", Buffer.from("private")),
    );
    await runAsSystem("clear private source", () => clearThread(f.db, h.run));
    const remove = vi.spyOn(h.sandbox, "koalaRemoveWorkspaceFiles");
    await koalaUsePurgeFiles(h.deps as never);
    const calls = remove.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    await f.owner.query(
      'UPDATE koala_use_origins SET "purgedAt"=now()-interval \'2 hours\' WHERE "purgedAt" IS NOT NULL',
    );
    await koalaUsePurgeFiles(h.deps as never);
    expect(remove.mock.calls.length).toBe(calls);
  }, 120_000);
  it("cleans both the old computer and the agent's replacement computer", async () => {
    const h = await setup();
    await runAsSystem("tracked file on the previous computer", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "tracked.txt", Buffer.from("private")),
    );
    const replacement = await h.sandbox.provision(
      { botId: f.id("replacement"), homePath: directory },
      h.context,
    );
    await runAsSystem("move the invented agent", async () => {
      await f.db.computer.create({
        data: {
          id: replacement.id,
          spaceId: h.run.spaceId,
          userId: f.id("T"),
          scope: "dedicated",
          scopeKey: f.id("replacement"),
          homeKey: f.id("replacement-home"),
          kind: "fake",
          providerRef: replacement.providerRef,
          state: "running",
        },
      });
      await f.db.bot.update({ where: { id: h.run.botId }, data: { computerId: replacement.id } });
    });
    const file = `${h.root}/untracked.txt`;
    for (const ref of [h.ref, replacement])
      await h.sandbox.writeFile(
        ref,
        { path: file, content: Buffer.from("copied private file") },
        h.context,
      );
    for (const home of [f.id("home"), f.id("replacement-home")])
      await h.home.writeFile(home, file, "copied private file", h.context);
    await runAsSystem("clear after moving computer", () => clearThread(f.db, h.run));
    await koalaUsePurgeFiles(h.deps as never);
    for (const ref of [h.ref, replacement])
      await expect(h.sandbox.readFile(ref, file, h.context)).rejects.toThrow();
    for (const home of [f.id("home"), f.id("replacement-home")])
      await expect(h.home.readFile(home, file, h.context)).rejects.toThrow();
  }, 120_000);
  it.each(["tools", "browser"] as const)(
    "%s rejects a provider write completing after clear, and purges its old generation",
    async (surface) => {
      const h = await setup();
      let release!: () => void;
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      const writing = new Promise<void>((resolve) => {
        started = resolve;
      });
      const original = h.sandbox.writeFile.bind(h.sandbox);
      vi.spyOn(h.sandbox, "writeFile").mockImplementation(async (...args) => {
        started();
        await waiting;
        return original(...args);
      });
      const result = runAsSystem("late provider write", () =>
        surface === "tools"
          ? koalaUseWriteFile(h.sandbox, h.workspace, "late.txt", Buffer.from("late private"))
          : koalaUseBrowserWrite(
              h.browser as never,
              `${h.root}/late.txt`,
              Buffer.from("late private"),
            ),
      ).then(
        () => null,
        (error: unknown) => error,
      );
      await writing;
      await f.owner.query("SET lock_timeout='250ms'");
      try {
        await runAsSystem("clear during provider I/O", () => clearThread(f.db, h.run));
        await koalaUsePurgeFiles(h.deps as never);
      } finally {
        release();
      }
      expect(await result).toBeInstanceOf(Error);
      await expect(
        koalaUseBrowserRead(h.browser as never, `${h.root}/late.txt`, 1000),
      ).rejects.toThrow();
      await koalaUsePurgeFiles(h.deps as never);
      await expect(h.sandbox.readFile(h.ref, `${h.root}/late.txt`, h.context)).rejects.toThrow();
    },
    120_000,
  );
});
