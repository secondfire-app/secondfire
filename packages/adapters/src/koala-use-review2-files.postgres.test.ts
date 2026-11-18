import { mkdtemp, rm } from "node:fs/promises";
import { deferred } from "@rakazo/core/test-async";
import { clearThread, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { koalaUseBrowserWrite } from "./koala-use-file-browser.js";
import { koalaUseHomeSweeper, koalaUsePurgeFiles } from "./koala-use-file-cleanup.js";
import { koalaUseFileWriteLease } from "./koala-use-file-write.js";
import { koalaUseWriteFile } from "./koala-use-files.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import { LocalAgentHomeStore } from "./storage/home.js";

it("runs the original home sweep even if the cleanup query fails", async () => {
  const sweep = vi.fn(async () => undefined);
  await koalaUseHomeSweeper(
    {
      prisma: {
        $queryRaw: async () => {
          throw new Error("invented database outage");
        },
      },
    } as never,
    sweep,
  )().catch(() => undefined);
  expect(sweep).toHaveBeenCalledOnce();
});

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala second review: cleanup queue, common writes and expired leases", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let directory: string;
  afterEach(async () => {
    await f?.cleanup();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  async function setup() {
    f = await createKoalaUseFixture();
    directory = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/revisione-2/files-",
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
  it.each(["primary", "everyone", "solo"] as const)(
    "%s chat without private files queues no computer or home cleanup",
    async (kind) => {
      const h = await setup();
      if (kind === "everyone")
        await f.owner.query(
          `INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient) VALUES ($1,$2,$3,'everyone')`,
          [f.id("everyone"), h.run.spaceId, h.run.threadId],
        );
      if (kind === "solo")
        await f.owner.query('DELETE FROM space_members WHERE "spaceId"=$1 AND "userId"<>$2', [
          h.run.spaceId,
          h.run.userId,
        ]);
      const remove = vi.spyOn(h.sandbox, "koalaRemoveWorkspaceFiles");
      const home = vi.spyOn(h.home, "koalaRemoveFiles");
      await runAsSystem("clear a common chat without private files", () =>
        clearThread(f.db, kind === "primary" ? f.runs.automatic : h.run),
      );
      expect.soft((await f.owner.query("SELECT * FROM koala_use_file_cleanup")).rows).toEqual([]);
      await koalaUsePurgeFiles(h.deps as never);
      expect(remove).not.toHaveBeenCalled();
      expect(home).not.toHaveBeenCalled();
    },
    120_000,
  );

  it("still queues private files after the chat becomes common", async () => {
    const h = await setup();
    await runAsSystem("create a private file before sharing", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "old.txt", Buffer.from("private")),
    );
    await f.owner.query(
      `INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient) VALUES ($1,$2,$3,'everyone')`,
      [f.id("everyone"), h.run.spaceId, h.run.threadId],
    );
    await runAsSystem("clear after sharing", () => clearThread(f.db, h.run));
    await koalaUsePurgeFiles(h.deps as never);
    await expect(h.sandbox.readFile(h.ref, `${h.root}/old.txt`, h.context)).rejects.toThrow();
  }, 120_000);

  it("a hundred failing folders do not starve the next cleanup", async () => {
    const h = await setup();
    await f.owner.query(`UPDATE computers SET state='starting' WHERE id=$1`, [h.ref.id]);
    await f.owner.query(
      `INSERT INTO koala_use_file_cleanup ("spaceId","threadKey",generation,"botKey","computerIds","createdAt") SELECT $1,$2||n,0,$3,ARRAY[$4],now()-interval '1 day' FROM generate_series(1,100) n`,
      [h.run.spaceId, f.id("broken-"), h.run.botId, h.ref.id],
    );
    await f.owner.query(
      `INSERT INTO koala_use_file_cleanup ("spaceId","threadKey",generation,"botKey") VALUES ($1,$2,0,$3)`,
      [h.run.spaceId, f.id("healthy"), h.run.botId],
    );
    await koalaUsePurgeFiles(h.deps as never);
    await koalaUsePurgeFiles(h.deps as never);
    expect(
      (
        await f.owner.query('SELECT "purgedAt" FROM koala_use_file_cleanup WHERE "threadKey"=$1', [
          f.id("healthy"),
        ])
      ).rows[0].purgedAt,
    ).not.toBeNull();
  }, 120_000);

  it.each(["tools", "browser"] as const)(
    "%s keeps concurrent common writes free of private leases",
    async (surface) => {
      const h = await setup();
      const started = deferred<void>();
      const release = deferred<void>();
      const original = h.sandbox.writeFile.bind(h.sandbox);
      let count = 0;
      vi.spyOn(h.sandbox, "writeFile").mockImplementation(async (...args) => {
        if (++count === 1) {
          started.resolve();
          await release.promise;
        }
        return original(...args);
      });
      const workspace = {
        ...h.workspace,
        context: { ...h.context, ...f.runs.automatic, runId: f.runs.automatic.id },
      };
      const write = () =>
        runAsSystem("write a common file", () =>
          surface === "tools"
            ? koalaUseWriteFile(h.sandbox, workspace, "common.txt", Buffer.from("common"))
            : koalaUseBrowserWrite(h.browser as never, "common.txt", Buffer.from("common")),
        ).then(
          () => null,
          (error: unknown) => error,
        );
      const first = write();
      await started.promise;
      try {
        expect.soft((await f.owner.query("SELECT * FROM koala_use_file_writes")).rows).toEqual([]);
        expect.soft(await write()).toBeNull();
      } finally {
        release.resolve();
      }
      expect(await first).toBeNull();
    },
    120_000,
  );

  it("renews a private lease during a long provider write", async () => {
    const h = await setup();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await runAsSystem("long private write", () =>
        koalaUseFileWriteLease(
          f.db,
          {
            id: f.id("long-write"),
            spaceId: h.run.spaceId,
            botId: h.run.botId,
            threadKey: h.run.threadId,
            generation: 0,
          },
          async (assertLease) => {
            await f.owner.query(
              `UPDATE koala_use_file_writes SET "expiresAt"=clock_timestamp()+interval '5 seconds' WHERE id=$1`,
              [f.id("long-write")],
            );
            await vi.advanceTimersByTimeAsync(60_000);
            await assertLease(f.db);
            expect(
              (
                await f.owner.query(
                  `SELECT "expiresAt">clock_timestamp()+interval '8 minutes' AS renewed FROM koala_use_file_writes WHERE id=$1`,
                  [f.id("long-write")],
                )
              ).rows[0].renewed,
            ).toBe(true);
            await assertLease(f.db);
          },
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  }, 120_000);

  it("removes a crashed writer's expired lease and its already-written private bytes", async () => {
    const h = await setup();
    await f.owner.query(
      `INSERT INTO koala_use_file_writes (id,"spaceId","botId","threadKey",generation,token,"expiresAt") VALUES ($1,$2,$3,$4,0,'crashed',clock_timestamp()-interval '1 second')`,
      [f.id("crashed"), h.run.spaceId, h.run.botId, h.run.threadId],
    );
    await h.sandbox.writeFile(
      h.ref,
      { path: `${h.root}/crashed.txt`, content: Buffer.from("private bytes") },
      h.context,
    );
    await runAsSystem("clear a chat after the writer died", () => clearThread(f.db, h.run));
    await koalaUsePurgeFiles(h.deps as never);
    expect.soft((await f.owner.query("SELECT * FROM koala_use_file_writes")).rows).toEqual([]);
    await expect(h.sandbox.readFile(h.ref, `${h.root}/crashed.txt`, h.context)).rejects.toThrow();
  }, 120_000);

  it("still purges an unfinished private write when the chat becomes common before clearing", async () => {
    const h = await setup();
    const started = deferred<void>();
    const release = deferred<void>();
    const write = h.sandbox.writeFile.bind(h.sandbox);
    vi.spyOn(h.sandbox, "writeFile").mockImplementation(async (...args) => {
      started.resolve();
      await release.promise;
      return write(...args);
    });
    const writer = runAsSystem("private write before sharing", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "late-common.txt", Buffer.from("private")),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    await started.promise;
    try {
      await f.owner.query(
        `INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient) VALUES ($1,$2,$3,'everyone')`,
        [f.id("everyone"), h.run.spaceId, h.run.threadId],
      );
      await runAsSystem("clear after sharing during a private write", () =>
        clearThread(f.db, h.run),
      );
    } finally {
      release.resolve();
    }
    expect(await writer).toBeInstanceOf(Error);
    await koalaUsePurgeFiles(h.deps as never);
    await expect(
      h.sandbox.readFile(h.ref, `${h.root}/late-common.txt`, h.context),
    ).rejects.toThrow();
  }, 120_000);

  it("does not mark a folder purged when a late lease release happened during removal", async () => {
    const h = await setup();
    const started = deferred<void>();
    const release = deferred<void>();
    const write = h.sandbox.writeFile.bind(h.sandbox);
    vi.spyOn(h.sandbox, "writeFile").mockImplementation(async (...args) => {
      started.resolve();
      await release.promise;
      return write(...args);
    });
    const writer = runAsSystem("late private write", () =>
      koalaUseWriteFile(h.sandbox, h.workspace, "late.txt", Buffer.from("late")),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    await started.promise;
    await runAsSystem("clear during a stalled lease", () => clearThread(f.db, h.run));
    await f.owner.query(
      `UPDATE koala_use_file_writes SET "expiresAt"=clock_timestamp()-interval '1 second'`,
    );
    const remove = h.sandbox.koalaRemoveWorkspaceFiles.bind(h.sandbox);
    vi.spyOn(h.sandbox, "koalaRemoveWorkspaceFiles").mockImplementationOnce(async (...args) => {
      await remove(...args);
      release.resolve();
      expect(await writer).toBeInstanceOf(Error);
    });
    try {
      await koalaUsePurgeFiles(h.deps as never);
    } finally {
      release.resolve();
    }
    expect
      .soft(
        (
          await f.owner.query(
            'SELECT "purgedAt" FROM koala_use_file_cleanup WHERE "threadKey"=$1',
            [h.run.threadId],
          )
        ).rows[0].purgedAt,
      )
      .toBeNull();
    await koalaUsePurgeFiles(h.deps as never);
    await expect(h.sandbox.readFile(h.ref, `${h.root}/late.txt`, h.context)).rejects.toThrow();
  }, 120_000);

  it("clearing a chat never turns a legacy bound attachment into a company-wide orphan", async () => {
    const h = await setup();
    await runAsSystem("invented pre-installation attachment", async () => {
      const artifact = await f.db.artifact.create({
        data: {
          spaceId: h.run.spaceId,
          userId: h.run.userId,
          botId: h.run.botId,
          name: "legacy.txt",
          mimeType: "text/plain",
          size: 1,
          hash: "invented",
          storageKey: "legacy-private",
        },
      });
      await f.owner.query(
        'INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES ($1,$2)',
        [h.run.threadId, artifact.id],
      );
      await f.owner.query(`DELETE FROM koala_use_origins WHERE kind='artifact' AND "itemId"=$1`, [
        artifact.id,
      ]);
      expect(
        (
          await f.owner.query(
            `SELECT * FROM koala_use_origins WHERE kind='artifact' AND "itemId"=$1`,
            [artifact.id],
          )
        ).rows,
      ).toEqual([]);
      await clearThread(f.db, h.run);
      expect(
        await runAsTenant({ spaceId: h.run.spaceId, userId: f.id("N") }, () =>
          f.db.artifact.findUnique({ where: { id: artifact.id } }),
        ),
      ).toBeNull();
    });
  }, 120_000);
});
