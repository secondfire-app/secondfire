import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { AdapterContext, ArtifactStreamPut } from "@secondfire/adapter-kit";
import { LocalArtifactStore } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { asSystem, createDb } from "@secondfire/db";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  mountChunkedArtifactUploadRoutes,
  sweepExpiredArtifactUploadParts,
} from "./artifact-chunked-uploads.js";

const databaseUrl = process.env.DATABASE_URL;
const postgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

postgres("upload reservations across two HTTP servers (PostgreSQL)", () => {
  const org = `upload-reservations-${process.pid}-${Date.now()}`;
  const spaces = [`${org}-one`, `${org}-two`];
  const person = `${org}-person`;
  const other = `${org}-other`;
  const sockets: ReturnType<typeof serve>[] = [];
  let root: string;
  let left: string;
  let right: string;
  let setupDb: ReturnType<typeof createDb>;
  let firstDb: ReturnType<typeof createDb>;
  let secondDb: ReturnType<typeof createDb>;
  let firstStore: LocalArtifactStore;
  let afterWrite: (() => Promise<void>) | undefined;

  class PausableStore extends LocalArtifactStore {
    override async putStream(input: ArtifactStreamPut, context: AdapterContext) {
      const result = await super.putStream(input, context);
      await afterWrite?.();
      return result;
    }
  }

  async function instance(db: ReturnType<typeof createDb>, artifacts: LocalArtifactStore) {
    const app = new Hono();
    mountChunkedArtifactUploadRoutes(
      app,
      "/api/artifacts",
      {
        prisma: db.prisma,
        artifacts,
        env: { maxUploadSizeBytes: 6 },
        events: { publishSpaceChange: async () => {} },
      } as never,
      async (request): Promise<Actor | null> => {
        const spaceId = request.headers.get("x-test-space");
        const userId = request.headers.get("x-test-user");
        return spaceId && userId
          ? { spaceId, userId, email: "fixture@example.test", isDeploymentOwner: false }
          : null;
      },
      {
        webOrigin: "http://127.0.0.1",
        apiUrl: "http://127.0.0.1",
        authUrl: "http://127.0.0.1",
        authSecret: "upload-reservation-test-only",
      },
      {
        contextBot: async () => "fixture-bot",
        failure: (_context, error) => {
          throw error;
        },
      },
    );
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
    sockets.push(server);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing HTTP address");
    return `http://127.0.0.1:${address.port}/api/artifacts/uploads`;
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "secondfire-upload-reservations-"));
    // The deploy harness provides an owner for fixtures and the restricted app login for requests.
    setupDb = createDb(process.env.DATABASE_MIGRATION_URL ?? databaseUrl!);
    firstDb = createDb(databaseUrl!, { applicationName: "upload-test-one" });
    secondDb = createDb(databaseUrl!, { applicationName: "upload-test-two" });
    const system = asSystem(setupDb.prisma);
    await system.organization.create({
      data: { id: org, name: org, slug: org, createdAt: new Date() },
    });
    await system.space.createMany({
      data: spaces.map((id) => ({ id, organizationId: org, name: id })),
    });
    firstStore = new PausableStore(root);
    [left, right] = await Promise.all([
      instance(firstDb, firstStore),
      instance(secondDb, new LocalArtifactStore(root)),
    ]);
  });

  afterAll(async () => {
    for (const socket of sockets)
      await new Promise<void>((resolve) => socket.close(() => resolve()));
    if (setupDb) await asSystem(setupDb.prisma).organization.deleteMany({ where: { id: org } });
    for (const db of [firstDb, secondDb, setupDb]) {
      if (!db) continue;
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });

  function headers(spaceId: string, userId: string) {
    return { "x-test-space": spaceId, "x-test-user": userId };
  }

  async function open(url: string, spaceId = spaces[0]!, userId = person) {
    const auth = headers(spaceId, userId);
    const response = await fetch(url, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({
        botId: "fixture-bot",
        name: "test.txt",
        mimeType: "text/plain",
        size: 4,
        chunkSize: 4,
      }),
    });
    expect(response.status).toBe(200);
    const { uploadId, uploadToken } = (await response.json()) as {
      uploadId: string;
      uploadToken: string;
    };
    return {
      uploadId,
      put: (instance: string, body = "test") =>
        fetch(`${instance}/${uploadId}/parts/1`, {
          method: "PUT",
          headers: {
            ...auth,
            "content-type": "application/octet-stream",
            "x-rakazo-upload-token": uploadToken,
          },
          body,
        }),
      abort: (instance: string) =>
        fetch(`${instance}/${uploadId}`, {
          method: "DELETE",
          headers: { ...auth, "x-rakazo-upload-token": uploadToken },
        }),
    };
  }

  it("counts a person's writes across spaces, counts other people only for the same space, and replays one receipt", async () => {
    const original = await open(left);
    const inOtherSpace = await open(right, spaces[1]);
    const byOtherPerson = await open(right, spaces[0], other);
    const independent = await open(right, spaces[1], other);
    const entered = deferred<void>();
    const resume = deferred<void>();
    afterWrite = () => {
      entered.resolve();
      return resume.promise;
    };
    const uploading = original.put(left);
    try {
      await Promise.race([
        entered.promise,
        uploading.then((response) => {
          throw new Error(`Upload stopped before writing, status ${response.status}`);
        }),
      ]);
      const row = await asSystem(setupDb.prisma).artifactUploadPart.findFirstOrThrow({
        where: { uploadId: original.uploadId },
      });
      expect(row.writingUntil).toBeInstanceOf(Date);
      expect(await readdir(join(root, "artifacts", spaces[0]!))).toEqual([row.storageKey]);
      expect((await original.put(right)).status).toBe(409);
      for (const upload of [inOtherSpace, byOtherPerson]) {
        const response = await upload.put(right);
        expect(response.status).toBe(413);
        expect(await response.json()).toEqual({ error: "ATTACHMENT_UPLOAD_OPEN_QUOTA" });
      }
      expect((await independent.put(right)).status).toBe(200);
    } finally {
      afterWrite = undefined;
      resume.resolve();
      const committed = await uploading;
      expect(committed.status).toBe(200);
      const replay = await original.put(right, "days");
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await committed.json());
      expect((await original.abort(right)).status).toBe(200);
      expect((await independent.abort(right)).status).toBe(200);
    }
  });

  it("deletes an expired attempt by its own key and does not let the late writer erase its retry", async () => {
    const original = await open(left);
    const entered = deferred<void>();
    const resume = deferred<void>();
    afterWrite = () => {
      entered.resolve();
      return resume.promise;
    };
    const uploading = original.put(left);
    try {
      await Promise.race([
        entered.promise,
        uploading.then((response) => {
          throw new Error(`Upload stopped before writing, status ${response.status}`);
        }),
      ]);
      const system = asSystem(setupDb.prisma);
      const where = { uploadId: original.uploadId };
      const prior = await system.artifactUploadPart.findFirstOrThrow({ where });
      await system.artifactUploadPart.updateMany({ where, data: { writingUntil: new Date(0) } });
      expect(
        await sweepExpiredArtifactUploadParts({ prisma: secondDb.prisma, artifacts: firstStore })(),
      ).toBeGreaterThanOrEqual(1);
      expect(await readdir(join(root, "artifacts", spaces[0]!))).not.toContain(prior.storageKey);
      expect((await original.put(right)).status).toBe(200);
      const retry = await system.artifactUploadPart.findFirstOrThrow({ where });
      expect(retry.id).not.toBe(prior.id);
      expect(retry.storageKey).not.toBe(prior.storageKey);
      resume.resolve();
      expect((await uploading).status).toBe(409);
      expect(await readdir(join(root, "artifacts", spaces[0]!))).toEqual([retry.storageKey]);
    } finally {
      afterWrite = undefined;
      resume.resolve();
      await uploading;
      await original.abort(right);
    }
  });
});
