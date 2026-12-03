import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: at the end of a turn
 * Koala attaches the new result files of that turn without the model calling attach_file, and
 * reminds once an agent that says «te l'ho allegato» with nothing attached. Real requests and
 * turns on the restricted PostgreSQL role, with invented people and agents.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56711";
type Person = { cookie: string; actor: Actor };
type Block = { kind: string; text?: string; name?: string; artifactId?: string };

(available ? describe : describe.skip)("Koala result files in chat", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let member: Person;
  let directory: string;
  const agents: Record<string, string> = {};
  const db = () => asSystem(handles.prisma);

  const call = (person: Person, route: string, input: unknown = {}) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: person.cookie,
        "x-rakazo-space-id": owner.actor.spaceId,
      },
      body: JSON.stringify({ json: input }),
    });
  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const response = await call(person, route, input);
    const result = (await response.json()) as { json: T };
    if (response.status >= 400)
      throw new Error(`${route} ${response.status}: ${JSON.stringify(result)}`);
    return result.json;
  }
  async function signup(name: string): Promise<Person> {
    const response = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        email: `${randomUUID()}@koala.test`,
        password: "invented-password12",
        name,
      }),
    });
    expect(response.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(response);
    const me = await handles.app.request("/rpc/me", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ json: {} }),
    });
    return { cookie, actor: ((await me.json()) as { json: Actor }).json };
  }
  async function join(person: Person) {
    const space = await db().space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    await db().member.create({
      data: {
        id: randomUUID(),
        organizationId: space.organizationId,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await db().spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId: person.actor.userId } },
      update: {},
      create: {
        id: randomUUID(),
        organizationId: space.organizationId,
        spaceId: space.id,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
  }
  /** A new chat of the person with the agent. */
  const open = async (person: Person, agent: string) =>
    (
      await rpc<{ threadId: string }>(person, "koalaChats/create", {
        botId: agents[agent],
        clientNonce: randomUUID(),
      })
    ).threadId;
  /** The person writes in the chat and every turn it starts ends; returns those turns. */
  async function say(person: Person, agent: string, threadId: string, text: string) {
    const before = new Date();
    await rpc(person, "threads/send", {
      botId: agents[agent],
      threadId,
      text,
      clientNonce: randomUUID(),
    });
    await vi.waitFor(
      async () => {
        const runs = await db().run.findMany({ where: { threadId, createdAt: { gte: before } } });
        expect(runs.length).toBeGreaterThan(0);
        expect(
          runs
            .filter((run) => run.status !== "completed")
            .map(({ status, error }) => ({ status, error })),
        ).toEqual([]);
      },
      { timeout: 20_000, interval: 100 },
    );
    await handles.awaitIdle?.();
    return db().run.findMany({ where: { threadId, createdAt: { gte: before } } });
  }
  /** What the chat shows after `since`: the files, the notes and the agent's words, in order. */
  async function shown(threadId: string, since = 0) {
    const messages = await db().message.findMany({
      where: { threadId, seq: { gt: since } },
      orderBy: { seq: "asc" },
    });
    const blocks = messages.flatMap((message) =>
      (message.blocks as Block[]).map((block) => ({
        ...block,
        role: message.role,
        botId: message.botId,
      })),
    );
    return {
      last: messages.at(-1)?.seq ?? since,
      files: blocks.filter((block) => block.kind === "file" || block.kind === "image"),
      notes: blocks.filter((block) => block.kind === "meta").map((block) => block.text),
      words: blocks
        .filter((block) => block.kind === "text" && block.role === "bot")
        .map((block) => block.text),
    };
  }
  const seqOf = async (threadId: string) =>
    (await db().message.findFirst({ where: { threadId }, orderBy: { seq: "desc" } }))?.seq ?? 0;

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-result-files-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-result-files-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    member = await signup("Ada Inventata");
    await join(member);
    for (const name of ["Amministrazione", "Grafica"]) {
      const bot = await rpc<{ id: string }>(owner, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      agents[name] = bot.id;
      await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES (${`${bot.id}-everyone`},${owner.actor.spaceId},${bot.id},'everyone','full')`;
    }
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("brings to the chat a document and an archive the agent made and did not attach", async () => {
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    const [run] = await say(
      owner,
      "Amministrazione",
      chat,
      "koala risultati: scrivi relazione.docx, sito.zip, script.py, .bozza.pdf",
    );
    const after = await shown(chat, since);
    // The source file and the hidden one stay on the computer.
    expect(after.files.map((file) => file.name).sort()).toEqual(["relazione.docx", "sito.zip"]);
    expect(after.files.every((file) => file.role === "bot")).toBe(true);
    expect(after.words).toEqual(["Fatto: i file sono pronti."]);
    expect(after.notes).toEqual([]);

    // Each file is the agent's own artifact of this turn, as with attach_file.
    const artifacts = await db().artifact.findMany({ where: { runId: run!.id } });
    expect(artifacts.map((artifact) => artifact.name).sort()).toEqual([
      "relazione.docx",
      "sito.zip",
    ]);
    expect(new Set(artifacts.map((artifact) => artifact.botId))).toEqual(
      new Set([agents.Amministrazione]),
    );
    expect(artifacts.find((artifact) => artifact.name === "relazione.docx")?.mimeType).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );

    // The register: one entry per file sent, in the organization's audit log and in the
    // computer's activity.
    const audit = await db().auditEvent.findMany({
      where: { runId: run!.id, action: "koala.result_file.attached" },
    });
    expect(audit).toHaveLength(2);
    expect(audit.every((event) => event.actorId === agents.Amministrazione)).toBe(true);
    const commands = await db().event.findMany({
      where: { runId: run!.id, type: "computer.command" },
    });
    expect(
      commands
        .map((event) => event.payload as { kind?: string; command?: string })
        .filter((payload) => payload.kind === "attach_file")
        .map((payload) => payload.command)
        .sort(),
    ).toEqual(["relazione.docx", "sito.zip"]);

    // The person opens the file from the chat.
    const opened = await rpc<{ artifact: { name: string } }>(owner, "artifacts/get", {
      botId: agents.Amministrazione,
      threadId: chat,
      artifactId: after.files[0]!.artifactId,
    }).catch((error: Error) => error);
    expect(opened).not.toBeInstanceOf(Error);

    // The next turn does not send them again: they did not change.
    const again = await seqOf(chat);
    await say(owner, "Amministrazione", chat, "koala risultati: scrivi nota.txt");
    expect((await shown(chat, again)).files.map((file) => file.name)).toEqual(["nota.txt"]);
  }, 60_000);

  it("sends the ten newest of twelve files and says where the others are", async () => {
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    const names = Array.from({ length: 12 }, (_, index) => `consegne/file-${index + 1}.txt`);
    await say(owner, "Amministrazione", chat, `koala risultati: scrivi ${names.join(", ")}`);
    const after = await shown(chat, since);
    expect(after.files).toHaveLength(10);
    expect(after.notes).toEqual(["Altri 2 file nella cartella consegne/."]);
    // The two left behind are the oldest.
    expect(after.files.map((file) => file.name)).not.toContain("file-1.txt");
    expect(after.files.map((file) => file.name)).not.toContain("file-2.txt");
  }, 60_000);

  it("does not attach twice a file the agent attached with attach_file", async () => {
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    await say(owner, "Amministrazione", chat, "koala risultati: scrivi preventivo.txt e allega");
    const after = await shown(chat, since);
    expect(after.files.map((file) => file.name)).toEqual(["preventivo.txt"]);
  }, 60_000);

  it("attributes the file to the agent that made it, in a chat with more agents", async () => {
    const chat = await open(owner, "Amministrazione");
    expect(
      (await call(owner, "koalaChats/addAgent", { threadId: chat, botId: agents.Grafica })).status,
    ).toBe(200);
    const since = await seqOf(chat);
    const runs = await say(
      owner,
      "Amministrazione",
      chat,
      "@Grafica koala risultati: scrivi bozza.html",
    );
    const after = await shown(chat, since);
    const byGrafica = runs.filter((run) => run.botId === agents.Grafica);
    expect(byGrafica.length).toBeGreaterThan(0);
    const artifacts = await db().artifact.findMany({
      where: { runId: { in: runs.map((run) => run.id) }, name: "bozza.html" },
    });
    expect(artifacts.length).toBeGreaterThan(0);
    // Every file is of the agent whose turn made it, artifact and message alike.
    for (const artifact of artifacts) {
      const made = runs.find((run) => run.id === artifact.runId)!;
      expect(artifact.botId).toBe(made.botId);
      expect(after.files.find((file) => file.artifactId === artifact.id)?.botId).toBe(made.botId);
    }
    expect(artifacts.map((artifact) => artifact.botId)).toContain(agents.Grafica);
    const disks = await db().$queryRaw<{ botId: string; disk: string; assigned: boolean }[]>`
      SELECT DISTINCT o."botId", c.id AS disk, c."koalaBaseId" = b."computerId" AS assigned
      FROM koala_use_origins o JOIN computers c ON c.id=o."fileComputerId"
      JOIN bots b ON b.id=o."botId"
      WHERE o.kind='file' AND o."sourceArtifactId" IS NULL
        AND o."sourceThreadId"=${chat} AND o."spaceId"=${owner.actor.spaceId}`;
    expect(disks.map((row) => row.botId).sort()).toEqual(
      [agents.Amministrazione, agents.Grafica].sort(),
    );
    expect(new Set(disks.map((row) => row.disk)).size).toBe(2);
    expect(disks.every((row) => row.assigned)).toBe(true);
  }, 60_000);

  it("reminds the agent once when it says «te l'ho allegato» with no file, then tells the person", async () => {
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    const [run] = await say(owner, "Amministrazione", chat, "koala risultati: dichiara");
    const after = await shown(chat, since);
    expect(after.files).toEqual([]);
    // One reminder, inside the same turn: the agent answered it.
    expect(after.words.join("\n")).toContain("Te l'ho allegato qui sotto.");
    expect(after.words.join("\n")).toContain("Il file non c'è: non l'ho creato.");
    expect(after.notes).toEqual(["L'agente ha citato un file che non è stato allegato."]);
    expect(
      await db().auditEvent.count({
        where: { runId: run!.id, action: "koala.result_file.reminder" },
      }),
    ).toBe(1);
    expect(await db().run.count({ where: { threadId: chat } })).toBe(1);
  }, 60_000);

  it("says nothing more when the agent attaches the file after the reminder", async () => {
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    await say(owner, "Amministrazione", chat, "koala risultati: dichiara, poi allega verbale.txt");
    const after = await shown(chat, since);
    expect(after.files.map((file) => file.name)).toEqual(["verbale.txt"]);
    expect(after.notes).toEqual([]);
  }, 60_000);

  it("is a switch of the space, on at first, that only the owner and administrators change", async () => {
    type Setting = { autoAttach: boolean; canEdit: boolean };
    expect(await rpc<Setting>(member, "koalaResultFiles/get")).toEqual({
      autoAttach: true,
      canEdit: false,
    });
    expect((await call(member, "koalaResultFiles/set", { autoAttach: false })).status).toBe(403);
    expect(await rpc<Setting>(owner, "koalaResultFiles/set", { autoAttach: false })).toEqual({
      autoAttach: false,
      canEdit: true,
    });
    // The database refuses a member who writes directly, whatever the service says.
    const { runAsTenant } = await import("@rakazo/db");
    await expect(
      runAsTenant(
        { spaceId: owner.actor.spaceId, userId: member.actor.userId },
        () =>
          handles.prisma.$executeRaw`UPDATE koala_result_file_settings SET "autoAttach" = true
          WHERE "spaceId" = ${owner.actor.spaceId}`,
      ),
    ).resolves.toBe(0);

    // Off: the files stay on the computer, and the agent still attaches with attach_file.
    const chat = await open(owner, "Amministrazione");
    const since = await seqOf(chat);
    await say(owner, "Amministrazione", chat, "koala risultati: scrivi spento.pdf");
    expect((await shown(chat, since)).files).toEqual([]);
    const next = await seqOf(chat);
    await say(owner, "Amministrazione", chat, "koala risultati: scrivi acceso.txt e allega");
    expect((await shown(chat, next)).files.map((file) => file.name)).toEqual(["acceso.txt"]);

    expect(
      (await rpc<Setting>(owner, "koalaResultFiles/set", { autoAttach: true })).autoAttach,
    ).toBe(true);
  }, 60_000);
});
