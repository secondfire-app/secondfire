import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
import {
  FakeSandboxProvider,
  koalaUsePurgeFiles,
  LocalAgentHomeStore,
  LocalArtifactStore,
} from "@rakazo/adapters";
import { createThreadEvents, koalaComputerForWork, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala computer file RPCs preserve full-reader boundaries", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let sandbox: FakeSandboxProvider;
  let home: LocalAgentHomeStore;
  let root: string;
  let ref: ComputerRef;
  let artifacts: LocalArtifactStore;
  const disks = new Map<string, { id: string; homeKey: string; ref: ComputerRef }>();
  let privatePath: string;
  const actor = (person: string) => ({
    spaceId: fixture.id(person === "X" ? "other" : "space"),
    userId: fixture.id(person),
    email: `${person}@example.test`,
    isDeploymentOwner: false,
  });
  const context = (): AdapterContext => ({
    ...actor("M"),
    botId: fixture.id("bot"),
    operationId: "test",
    traceId: "test",
    signal: new AbortController().signal,
  });
  const api = (person: string) =>
    createRouterClient(
      createRouter({
        prisma: fixture.db,
        sandbox,
        home,
        jobs: { enqueue: async () => undefined, cancel: async () => undefined },
        events: createThreadEvents(fixture.db),
        artifacts,
        memoryProviders: { resolve: async () => undefined },
        env: { dataDir: root },
      } as unknown as RouterDeps),
      { context: { actor: actor(person), sessionId: "test" } },
    );
  const result = async (work: () => Promise<unknown>) => {
    try {
      return await work();
    } catch (error) {
      const row = error as { code?: string; message?: string };
      return { code: row.code, message: row.message };
    }
  };
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    root = await mkdtemp(join(tmpdir(), "koala-file-rpc-"));
    home = new LocalAgentHomeStore(root);
    artifacts = new LocalArtifactStore(root);
    sandbox = new FakeSandboxProvider();
    privatePath = `.koala-use/chats/${Buffer.from(fixture.id("private")).toString("base64url")}/secret.txt`;
    await runAsSystem("invented file RPC fixture", async () => {
      const base = await fixture.db.computer.create({
        data: {
          id: fixture.id("base"),
          spaceId: fixture.id("space"),
          userId: fixture.id("T"),
          scope: "dedicated",
          scopeKey: fixture.id("computer-scope"),
          homeKey: fixture.id("home"),
          kind: "fake",
        },
      });
      await fixture.db.bot.update({
        where: { id: fixture.id("bot") },
        data: { computerId: base.id },
      });
      for (const person of ["M", "N", "T", "A"]) {
        const disk = await koalaComputerForWork(
          fixture.db,
          { ...actor(person), botId: fixture.id("bot") },
          base,
        );
        const box = await sandbox.provision({ botId: disk.homeKey, homePath: root }, context());
        await fixture.db.computer.update({
          where: { id: disk.id },
          data: {
            providerRef: box.providerRef,
            state: "running",
            controlHolder: "user",
            controlUserId: fixture.id(person),
            controlBotId: fixture.id("bot"),
            controlLeaseId: fixture.id("lease-" + person),
            controlLeaseExpiresAt: new Date(Date.now() + 60_000_000),
          },
        });
        disks.set(person, { id: disk.id, homeKey: disk.homeKey, ref: box });
        await sandbox.writeFile(
          box,
          { path: "legacy.txt", content: Buffer.from("Common legacy file") },
          context(),
        );
        await home.writeFile(disk.homeKey, "legacy.txt", "Common legacy file", context());
      }
    });
    ref = disks.get("M")!.ref;
    await sandbox.writeFile(
      ref,
      { path: privatePath, content: Buffer.from("Private browser file eucalyptus-601") },
      context(),
    );
    await home.writeFile(
      disks.get("M")!.homeKey,
      privatePath,
      "Private browser file eucalyptus-601",
      context(),
    );
    const itemId = createHash("sha256")
      .update(JSON.stringify([disks.get("M")!.id, privatePath]))
      .digest("hex");
    await fixture.owner.query(
      'INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped","fileComputerId","filePath") VALUES (\'file\',$1,$2,$3,$4,$5,true,$6,$7)',
      [
        itemId,
        fixture.id("space"),
        fixture.id("bot"),
        fixture.id("private"),
        fixture.runs.M.id,
        disks.get("M")!.id,
        privatePath,
      ],
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
    if (root) await rm(root, { recursive: true, force: true });
  });
  it.each(["N", "T", "A"])(
    "hides a direct private path from %s in preview and download",
    async (person) => {
      for (const method of ["readFile", "downloadFile"] as const) {
        const call = (file: string) =>
          result(() => api(person).computer[method]({ botId: fixture.id("bot"), path: file }));
        expect(await call(privatePath)).toMatchObject({
          code: "NOT_FOUND",
          message: "file not found",
        });
        expect(await call(privatePath)).toEqual(await call("missing.txt"));
      }
    },
  );
  it("lets M read the file and changes N's access immediately with sharing", async () => {
    expect(
      await api("M").computer.readFile({ botId: fixture.id("bot"), path: privatePath }),
    ).toHaveProperty("content", "Private browser file eucalyptus-601");
    const thread = { botId: fixture.id("bot"), threadId: fixture.id("private") };
    const bytes = Buffer.from("Private browser file eucalyptus-601").toString("base64");
    const attachment = await api("M").artifacts.create({
      ...thread,
      name: "secret.txt",
      mimeType: "text/plain",
      contentBase64: bytes,
    });
    const get = () => api("N").artifacts.get({ ...thread, artifactId: attachment.id });
    await expect(get()).rejects.toThrow();
    await fixture.share("N");
    const virtual = `@chats/${Buffer.from(fixture.id("private")).toString("base64url")}/secret.txt`;
    const shared = await get();
    expect(shared.contentBase64).toBe(bytes);
    // Sharing a verified attachment permits an explicit copy into N's own computer.
    await expect(sandbox.readFile(disks.get("N")!.ref, privatePath, context())).rejects.toThrow();
    await api("N").computer.uploadFile({
      botId: thread.botId,
      path: virtual,
      contentBase64: shared.contentBase64,
    });
    expect(await api("N").computer.readFile({ botId: thread.botId, path: virtual })).toHaveProperty(
      "content",
      "Private browser file eucalyptus-601",
    );
    await fixture.revoke("N");
    await expect(get()).rejects.toThrow();
    expect(
      await result(() => api("N").computer.readFile({ botId: fixture.id("bot"), path: virtual })),
    ).toMatchObject({ code: "NOT_FOUND", message: "file not found" });
  });
  it("lists common files and readable chat names, never another person's chat", async () => {
    const own = await api("M").computer.files({ botId: fixture.id("bot"), path: "/" });
    expect(JSON.stringify(own)).toContain("Chat private");
    const other = await api("N").computer.files({ botId: fixture.id("bot"), path: "/" });
    expect(JSON.stringify(other)).not.toContain("Chat private");
    expect(JSON.stringify(other)).not.toContain(".koala-use");
    expect(other.some((row) => row.path === "legacy.txt")).toBe(true);
  });
  it("applies the same check to an upload into another chat", async () => {
    const before = await sandbox.readFile(ref, privatePath, context());
    const denied = await result(() =>
      api("N").computer.uploadFile({
        botId: fixture.id("bot"),
        path: privatePath,
        contentBase64: Buffer.from("Must not overwrite").toString("base64"),
      }),
    );
    expect(denied).toHaveProperty("code", "NOT_FOUND");
    expect(await sandbox.readFile(ref, privatePath, context())).toEqual(before);
  });
  it("enforces preview and listing while the computer is stopped", async () => {
    await fixture.owner.query("UPDATE computers SET state='stopped' WHERE id=$1", [
      disks.get("N")!.id,
    ]);
    try {
      const call = (file: string) =>
        result(() => api("N").computer.readFile({ botId: fixture.id("bot"), path: file }));
      expect(await call(privatePath)).toEqual(await call("missing.txt"));
      expect(
        JSON.stringify(await api("N").computer.files({ botId: fixture.id("bot"), path: "/" })),
      ).not.toContain(".koala-use");
    } finally {
      await fixture.owner.query("UPDATE computers SET state='running' WHERE id=$1", [
        disks.get("N")!.id,
      ]);
    }
  });
  it("clearing the source chat removes the live and persisted private file, keeping common files", async () => {
    expect(
      await api("M").threads.clear({ botId: fixture.id("bot"), threadId: fixture.id("private") }),
    ).toEqual({ ok: true });
    // Clearing hides the old generation atomically; the worker drains physical removal afterward.
    await koalaUsePurgeFiles({
      prisma: fixture.db,
      sandbox,
      home,
      artifacts: { remove: async () => undefined },
    } as never);
    await expect(sandbox.readFile(ref, privatePath, context())).rejects.toThrow();
    await expect(home.readFile(disks.get("M")!.homeKey, privatePath, context())).rejects.toThrow();
    expect(await home.readFile(disks.get("M")!.homeKey, "legacy.txt", context())).toBe(
      "Common legacy file",
    );
    await fixture.owner.query('UPDATE computers SET "controlUserId"=$1 WHERE id=$2', [
      fixture.id("M"),
      disks.get("M")!.id,
    ]);
    const virtualPath = `@chats/${Buffer.from(fixture.id("private")).toString("base64url")}/secret.txt`;
    expect(
      await api("M").computer.uploadFile({
        botId: fixture.id("bot"),
        path: virtualPath,
        contentBase64: Buffer.from("A new file after clearing").toString("base64"),
      }),
    ).toEqual({ ok: true });
    expect(
      await api("M").computer.readFile({ botId: fixture.id("bot"), path: virtualPath }),
    ).toHaveProperty("content", "A new file after clearing");
  });
});
