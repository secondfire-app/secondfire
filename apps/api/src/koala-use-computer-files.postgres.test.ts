import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRouterClient } from "@orpc/server";
import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
import { FakeSandboxProvider, koalaUsePurgeFiles, LocalAgentHomeStore } from "@rakazo/adapters";
import { createThreadEvents, runAsSystem } from "@rakazo/db";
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
        artifacts: { remove: async () => undefined },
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
    root = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/computer-files-",
    );
    home = new LocalAgentHomeStore(root);
    sandbox = new FakeSandboxProvider();
    ref = await sandbox.provision({ botId: fixture.id("bot"), homePath: root }, context());
    await runAsSystem("invented file RPC fixture", async () => {
      await fixture.db.computer.create({
        data: {
          id: ref.id,
          spaceId: fixture.id("space"),
          userId: fixture.id("T"),
          scope: "dedicated",
          scopeKey: fixture.id("computer-scope"),
          homeKey: fixture.id("home"),
          kind: "fake",
          providerRef: ref.providerRef,
          state: "running",
          controlHolder: "user",
          controlUserId: fixture.id("N"),
          controlBotId: fixture.id("bot"),
          controlLeaseId: "invented-lease",
          controlLeaseExpiresAt: new Date(Date.now() + 60_000_000),
        },
      });
      await fixture.db.bot.update({
        where: { id: fixture.id("bot") },
        data: { computerId: ref.id },
      });
    });
    privatePath = `.koala-use/chats/${Buffer.from(fixture.id("private")).toString("base64url")}/secret.txt`;
    for (const [file, text] of [
      [privatePath, "Private browser file eucalyptus-601"],
      ["legacy.txt", "Common legacy file"],
    ]) {
      await sandbox.writeFile(
        ref,
        { path: file!, content: new TextEncoder().encode(text) },
        context(),
      );
      await home.writeFile(fixture.id("home"), file!, text!, context());
    }
    const itemId = createHash("sha256")
      .update(JSON.stringify([ref.id, privatePath]))
      .digest("hex");
    await fixture.owner.query(
      'INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped","fileComputerId","filePath") VALUES (\'file\',$1,$2,$3,$4,$5,true,$6,$7)',
      [
        itemId,
        fixture.id("space"),
        fixture.id("bot"),
        fixture.id("private"),
        fixture.runs.M.id,
        ref.id,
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
    await fixture.share("N");
    const virtual = `@chats/${Buffer.from(fixture.id("private")).toString("base64url")}/secret.txt`;
    expect(
      await api("N").computer.readFile({ botId: fixture.id("bot"), path: virtual }),
    ).toHaveProperty("content", "Private browser file eucalyptus-601");
    await fixture.revoke("N");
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
    await fixture.owner.query("UPDATE computers SET state='stopped' WHERE id=$1", [ref.id]);
    try {
      const call = (file: string) =>
        result(() => api("N").computer.readFile({ botId: fixture.id("bot"), path: file }));
      expect(await call(privatePath)).toEqual(await call("missing.txt"));
      expect(
        JSON.stringify(await api("N").computer.files({ botId: fixture.id("bot"), path: "/" })),
      ).not.toContain(".koala-use");
    } finally {
      await fixture.owner.query("UPDATE computers SET state='running' WHERE id=$1", [ref.id]);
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
    await expect(home.readFile(fixture.id("home"), privatePath, context())).rejects.toThrow();
    expect(await home.readFile(fixture.id("home"), "legacy.txt", context())).toBe(
      "Common legacy file",
    );
    await fixture.owner.query('UPDATE computers SET "controlUserId"=$1 WHERE id=$2', [
      fixture.id("M"),
      ref.id,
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
