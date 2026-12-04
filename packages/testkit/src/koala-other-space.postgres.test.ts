/**
 * Koala fork, altro spazio (21/11/2026): nobody opens another company's content by changing an
 * identifier. Two invented spaces, two invented people, the whole HTTP app on PostgreSQL with
 * the restricted role. Anna owns space A; Bruno owns space B and is also a member of A.
 *
 * - Every RPC procedure that takes an identifier is called by Anna with the identifiers of
 *   Bruno's content in B, and again with identifiers that never existed: the answers must be
 *   the same, never 403, never with any of B's content, and B must not change.
 * - The same with Anna's own agent and chat around one foreign identifier, so a foreign file,
 *   message or record cannot be pulled into her own space.
 * - Bruno, inside A, against Anna's private chat with an agent they share: the same rule
 *   between colleagues.
 * - For each kind of content named in the task (files, memory, chats, Johnny's cases,
 *   practices, exports, computers) the answer is exactly 404.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createApp } from "@rakazo/api/app";
import { asSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";
import type { Answer, RpcProcedure } from "./koala-other-space.test-support.js";
import {
  ghostId,
  idPathsIn,
  isDestructive,
  kindOf,
  leaksIn,
  normalized,
  replaceIds,
  rpcProcedures,
  sampleInputs,
  valuesIn,
} from "./koala-other-space.test-support.js";
import type { Book } from "./koala-other-space-seed.test-support.js";
import { seedSpace } from "./koala-other-space-seed.test-support.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
type Person = { cookie: string; userId: string; spaceId: string };
type Outcome = {
  path: string;
  mode: string;
  input: unknown;
  ghostInput: unknown;
  real: Answer;
  ghost: Answer;
};
/**
 * The only 403s left: refusals of a whole function to this person (not a consultant, not the
 * server's administrator, a feature turned off, a request for another person's settings), the
 * same for any identifier, so they say nothing about content.
 */
const ROLE_REFUSALS = new Set([
  "accessGrants/revoke",
  "chatModels/acknowledge",
  "chatModels/get",
  "chatModels/set",
  "computer/releaseInterrupted",
  "consultant/comment",
  "consultant/comments",
  "consultant/document",
  "consultant/documents",
  "consultant/markRead",
  "consultant/removeComment",
  "marketplace/review",
  "meetings/join",
  "models/deployment/update",
  "models/media",
  "models/role",
  "models/setMedia",
  "models/setRole",
  "practiceChat/beginOAuth",
  "practiceChat/cancelOAuth",
  "practiceChat/completeOAuth",
  "practiceChat/connectModel",
  "practiceChat/finishOAuth",
  "practiceChat/submitOAuthCode",
  "security/events",
  "voice/setVoice",
]);
/** Functions for the owner and administrators, refused to a plain member whatever the input. */
const MEMBER_REFUSALS = new Set([
  "botSections/create",
  "koalaJohnny/write",
  "mcp/assignments/approve",
  "mcp/assignments/dismiss",
]);
/** A disabled route gives the same refusal for real and invented identifiers. */
const disabledPinning = (outcome: Outcome) =>
  outcome.path === "threads/setPin" &&
  outcome.real.status === 403 &&
  outcome.ghost.status === 403 &&
  outcome.real.text === outcome.ghost.text &&
  JSON.parse(outcome.real.text).json.message === "Message pinning unavailable.";

/** The field a replaced identifier belongs to: `artifactIds.[]` is an item of `artifactIds`. */
const fieldOf = (path: string) => path.replace(/\.\[\]$/, "");
/** What belongs to one person's private chat: the rest of the agent is shared in space A. */
const PRIVATE_KINDS = new Set(["threadId", "messageId", "artifactId", "familyId", "runId"]);

suite("Koala: nobody opens content of another space by changing an identifier", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let system: typeof handles.prisma;
  const tag = randomUUID().replaceAll("-", "").slice(0, 12);
  const markerA = `annaspazioa${tag}`;
  const markerB = `brunospaziob${tag}`;
  const dir = mkdtempSync(join(tmpdir(), "koala-other-space-"));
  const origin = "http://127.0.0.1:55481";
  const people = {} as Record<"anna" | "bruno", Person>;
  let own: Book;
  let foreign: Book;
  const outcomes: Outcome[] = [];
  const text = "invented";

  const request = (
    who: Person,
    route: string,
    input: unknown,
    space: string,
    signal?: AbortSignal,
  ) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        origin,
        cookie: who.cookie,
        "content-type": "application/json",
        "x-rakazo-space-id": space,
      },
      body: JSON.stringify({ json: input ?? {} }),
      signal,
    });
  const rpcAs =
    (who: Person, space: string) =>
    async <T = Record<string, unknown>>(route: string, input: unknown = {}): Promise<T> => {
      const response = await request(who, route, input, space);
      const body = await response.text();
      if (response.status !== 200) throw new Error(`${route} ${response.status}: ${body}`);
      return (JSON.parse(body) as { json: T }).json;
    };
  /** One call read whole; a stream is read for a moment, then closed. */
  async function answer(who: Person, path: string, input: unknown, space: string) {
    const abort = new AbortController();
    const response = await request(who, path, input, space, abort.signal);
    if (!response.headers.get("content-type")?.includes("event-stream") || !response.body)
      return { status: response.status, text: await response.text() };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let read = "";
    const until = Date.now() + 1500;
    while (Date.now() < until) {
      const next = await Promise.race([
        reader.read(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), until - Date.now())),
      ]);
      if (!next || next.done) break;
      read += decoder.decode(next.value);
    }
    abort.abort();
    await reader.cancel().catch(() => undefined);
    // A stream already answered 200; its first event carries the real answer.
    const status = Number(/"status":(\d{3})/.exec(read)?.[1] ?? response.status);
    return { status: read.includes("event: error") ? status : response.status, text: read };
  }
  async function compare(
    who: Person,
    procedure: RpcProcedure,
    mode: string,
    real: unknown,
    ghost: unknown,
  ) {
    const outcome: Outcome = {
      path: procedure.path,
      mode,
      input: real,
      ghostInput: ghost,
      real: await answer(who, procedure.path, real, people.anna.spaceId),
      ghost: await answer(who, procedure.path, ghost, people.anna.spaceId),
    };
    outcomes.push(outcome);
  }
  /** Fingerprint of every row of a space, to prove a sweep changed nothing there. */
  async function fingerprint(spaceId: string) {
    const tables = await system.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name = 'spaceId' ORDER BY table_name`;
    const out: Record<string, string> = {};
    for (const { table_name } of tables) {
      const [row] = await system.$queryRawUnsafe<Array<{ n: bigint; h: string | null }>>(
        `SELECT count(*) AS n, md5(string_agg(t::text, '|' ORDER BY t::text)) AS h FROM "${table_name}" t WHERE t."spaceId" = $1`,
        spaceId,
      );
      out[table_name] = `${row?.n}:${row?.h}`;
    }
    const [messages] = await system.$queryRaw<Array<{ h: string | null }>>`
      SELECT md5(string_agg(m::text, '|' ORDER BY m.id)) AS h FROM messages m
      JOIN threads t ON t.id = m."threadId" WHERE t."spaceId" = ${spaceId}`;
    out.messages = messages?.h ?? "";
    return out;
  }
  const privateChat = async (threadId: string) => {
    const [row] = await system.$queryRaw<Array<{ h: string | null }>>`
      SELECT md5(string_agg(m::text, '|' ORDER BY m.id)) AS h FROM messages m WHERE m."threadId" = ${threadId}`;
    return row?.h;
  };
  const procedures = () =>
    rpcProcedures()
      .filter((procedure) => procedure.idFields.length > 0)
      .sort((a, b) => Number(isDestructive(a.path)) - Number(isDestructive(b.path)));
  const differing = (list: Outcome[]) =>
    list
      .filter(
        (o) =>
          normalized(o.real, valuesIn(o.input), o.path) !==
          normalized(o.ghost, valuesIn(o.ghostInput), o.path),
      )
      .map(
        (o) => `${o.path} ${o.mode}: ${o.real.text.slice(0, 160)} | ${o.ghost.text.slice(0, 160)}`,
      );

  beforeAll(async () => {
    process.env.BETTER_AUTH_URL = origin;
    process.env.WEB_ORIGIN = origin;
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-other-space-encryption",
      dataDir: dir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      koalaJohnnyEnabled: true,
    });
    system = asSystem(handles.prisma);
    for (const name of ["anna", "bruno"] as const) {
      const response = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          name: name === "anna" ? "Anna Inventata" : "Bruno Inventato",
          email: `${name}-${tag}@example.test`,
          password: "invented-password12",
        }),
      });
      expect(response.status).toBe(200);
      const cookie = sessionCookieHeader(response);
      const me = await rpcAs({ cookie, userId: "", spaceId: "" }, "")<Person>("me");
      people[name] = { cookie, userId: me.userId, spaceId: me.spaceId };
    }
    const { anna, bruno } = people;
    expect(anna.spaceId).not.toBe(bruno.spaceId);
    // Bruno is also a plain member of Anna's space: two people, two spaces, one shared.
    const space = await system.space.findUniqueOrThrow({ where: { id: anna.spaceId } });
    await system.member.create({
      data: {
        id: `${tag}-bruno`,
        organizationId: space.organizationId,
        userId: bruno.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await system.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: anna.spaceId, userId: bruno.userId } },
      create: {
        id: `${tag}-bruno-space`,
        spaceId: anna.spaceId,
        userId: bruno.userId,
        organizationId: space.organizationId,
        role: "member",
        createdAt: new Date(),
      },
      update: { role: "member" },
    });
    own = await seedSpace({ rpc: rpcAs(anna, anna.spaceId), ...anna }, system, markerA);
    foreign = await seedSpace({ rpc: rpcAs(bruno, bruno.spaceId), ...bruno }, system, markerB);
    await handles.awaitIdle?.();
  }, 600_000);

  afterAll(async () => {
    const out = process.env.KOALA_OTHER_SPACE_OUT;
    if (out) writeFileSync(out, JSON.stringify({ own, foreign, outcomes }, null, 1));
    await handles?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("answers another space's identifiers exactly as identifiers that never existed", async () => {
    const before = await fingerprint(foreign.spaceId!);
    const start = outcomes.length;
    for (const procedure of procedures()) {
      const value = (book: Book, path: string) => {
        const kind = kindOf(procedure.path, path);
        return (kind && book[kind]) || undefined;
      };
      for (const input of sampleInputs(procedure)) {
        const ghosts = new Map<string, string>();
        const ghost = (path: string) => ghosts.get(path) ?? ghosts.set(path, ghostId()).get(path)!;
        await compare(
          people.anna,
          procedure,
          "foreign",
          replaceIds(input, (path) => value(foreign, path) ?? ghost(path)),
          replaceIds(input, () => ghostId()),
        );
        const mapped = idPathsIn(input).filter((path) => value(foreign, path) && value(own, path));
        if (mapped.length < 2) continue;
        for (const field of mapped) {
          const around = (path: string) => value(own, path) ?? ghost(path);
          await compare(
            people.anna,
            procedure,
            `mixed:${field}`,
            replaceIds(input, (path) =>
              field === fieldOf(path) ? value(foreign, path)! : around(path),
            ),
            replaceIds(input, (path) => (field === fieldOf(path) ? ghostId() : around(path))),
          );
        }
      }
    }
    await handles.awaitIdle?.();
    const sweep = outcomes.slice(start);
    expect(sweep.filter((o) => o.real.status !== 400).length).toBeGreaterThan(300);
    const leaked = sweep
      .map((o) => ({ ...o, found: leaksIn(o.real, o.input, foreign, markerB) }))
      .filter((o) => o.found.length)
      .map((o) => `${o.path} ${o.mode} ${o.real.status}: ${o.found.join(", ")}`);
    expect(leaked).toEqual([]);
    expect(differing(sweep)).toEqual([]);
    const deploymentUpdates = sweep.filter((o) => o.path === "models/deployment/update");
    expect(deploymentUpdates.length).toBeGreaterThan(0);
    for (const outcome of deploymentUpdates) {
      expect(outcome.real.status).toBe(403);
      expect(outcome.ghost.status).toBe(403);
    }
    // These new settings reject another account before looking up any media connection.
    for (const path of ["models/media", "models/setMedia"]) {
      const foreignSettings = sweep.filter(
        (o) =>
          o.path === path && o.mode === "foreign" && idPathsIn(o.input).includes("expectedUserId"),
      );
      expect(foreignSettings.length).toBeGreaterThan(0);
      for (const outcome of foreignSettings) {
        expect(outcome.real.status).toBe(403);
        expect(outcome.ghost.status).toBe(403);
      }
    }
    const voices = sweep.filter(
      (entry) => entry.path === "voice/setVoice" && entry.mode === "foreign",
    );
    expect(voices.length).toBeGreaterThan(0);
    for (const outcome of voices) {
      expect(outcome.real.status).toBe(403);
      expect(outcome.ghost.status).toBe(403);
      expect(outcome.real.text).toContain("Il servizio vocale lo configura l’azienda.");
      expect(outcome.ghost.text).toBe(outcome.real.text);
    }
    // Consent on the person's own readable page requires the named company model.
    const pageRefusals = sweep.filter(
      (o) =>
        o.path === "aiConsent/status" &&
        o.mode.startsWith("mixed:") &&
        (o.input as { pageId?: string })?.pageId === own.pageId &&
        (o.ghostInput as { pageId?: string })?.pageId === own.pageId &&
        o.real.status === 403,
    );
    expect(own.pageId).toBeTruthy();
    expect(pageRefusals.length).toBeGreaterThan(0);
    for (const outcome of pageRefusals) {
      expect(outcome.ghost).toEqual(outcome.real);
      expect(JSON.parse(outcome.real.text).json).toEqual({
        defined: false,
        code: "FORBIDDEN",
        status: 403,
        message:
          "Puoi leggere e commentare la pagina. Per farla riscrivere, l’azienda deve concedere lo stesso modello a te e all’agente.",
      });
    }
    const forbidden = sweep
      .filter(
        (o) =>
          o.real.status === 403 &&
          !ROLE_REFUSALS.has(o.path) &&
          !pageRefusals.includes(o) &&
          !disabledPinning(o),
      )
      .map((o) => `${o.path} ${o.mode}: ${o.real.text.slice(0, 160)}`);
    expect(forbidden).toEqual([]);
    const failed = sweep
      .filter((o) => o.real.status >= 500 && o.path !== "models/beginOAuth")
      .map((o) => `${o.path} ${o.mode}: ${o.real.text.slice(0, 160)}`);
    expect(failed).toEqual([]);
    expect(await fingerprint(foreign.spaceId!)).toEqual(before);
  }, 900_000);

  it("keeps a person's private chat closed to a colleague of the same space", async () => {
    const before = await privateChat(own.threadId!);
    const start = outcomes.length;
    for (const procedure of procedures()) {
      for (const input of sampleInputs(procedure)) {
        const fields = idPathsIn(input).filter((path) =>
          PRIVATE_KINDS.has(kindOf(procedure.path, path) ?? ""),
        );
        const shared = (path: string) => {
          const kind = kindOf(procedure.path, path);
          return (kind && !PRIVATE_KINDS.has(kind) && own[kind]) || ghostId();
        };
        for (const field of fields) {
          const kind = kindOf(procedure.path, field)!;
          if (!own[kind]) continue;
          await compare(
            people.bruno,
            procedure,
            `private:${field}`,
            replaceIds(input, (path) => (field === fieldOf(path) ? own[kind]! : shared(path))),
            replaceIds(input, (path) => (field === fieldOf(path) ? ghostId() : shared(path))),
          );
        }
      }
    }
    const sweep = outcomes.slice(start);
    expect(sweep.length).toBeGreaterThan(50);
    const leaked = sweep
      .map((o) => ({ ...o, found: leaksIn(o.real, o.input, privateBook(own), markerA) }))
      .filter((o) => o.found.length)
      .map((o) => `${o.path} ${o.mode} ${o.real.status}: ${o.found.join(", ")}`);
    expect(leaked).toEqual([]);
    expect(differing(sweep)).toEqual([]);
    // Bruno is a plain member: functions kept for the owner and administrators refuse him before
    // they look at any identifier.
    const forbidden = sweep
      .filter((o) => o.real.status === 403 && !MEMBER_REFUSALS.has(o.path) && !disabledPinning(o))
      .map((o) => `${o.path} ${o.mode}: ${o.real.text.slice(0, 160)}`);
    expect(forbidden).toEqual([]);
    expect(sweep.filter((o) => o.real.status >= 500).map((o) => o.path)).toEqual([]);
    expect(await privateChat(own.threadId!)).toBe(before);
  }, 900_000);

  /** The private chat's own records, and its title, file and message as text to look for. */
  const privateBook = (book: Book) =>
    Object.fromEntries(
      Object.entries(book).filter(([kind]) => PRIVATE_KINDS.has(kind) || kind === "artifactBase64"),
    );

  it("answers 404, with nothing of B, for every kind of content in the task", async () => {
    const b = foreign;
    const a = own;
    const calls: Array<[string, Record<string, unknown>]> = [
      // Files and attachments, their versions, levels and previews.
      ["artifacts/get", { botId: b.botId, artifactId: b.artifactId }],
      ["artifacts/get", { botId: a.botId, artifactId: b.artifactId }],
      ["artifacts/get", { botId: a.botId, threadId: b.threadId, artifactId: b.artifactId }],
      ["artifacts/getById", { artifactId: b.artifactId }],
      ["artifacts/listVersions", { familyId: b.artifactId }],
      ["artifacts/remove", { artifactId: b.artifactId }],
      ["koalaDataLevels/document", { artifactId: b.artifactId }],
      ["koalaDataLevels/change", { artifactId: b.artifactId, level: "pubblico" }],
      ["threads/send", { botId: a.botId, artifactIds: [b.artifactId], clientNonce: ghostId() }],
      ["pages/get", { pageId: b.pageId }],
      ["pages/setVisibility", { pageId: b.pageId, visibility: "link" }],
      ["consultantShares/forPage", { pageId: b.pageId }],
      // Memory documents.
      ["memory/list", { botId: b.botId }],
      ["memory/exportMarkdown", { botId: b.botId }],
      ["memory/budget", { botId: b.botId }],
      ["memory/update", { documentId: b.documentId, content: text }],
      ["memory/remove", { documentId: b.documentId }],
      // Chats and messages.
      ["threads/get", { botId: b.botId }],
      ["threads/get", { botId: a.botId, threadId: b.threadId }],
      ["threads/messages", { botId: a.botId, threadId: b.threadId }],
      ["threads/messages", { botId: b.botId, around: { messageId: b.messageId } }],
      ["threads/head", { botId: a.botId, threadId: b.threadId }],
      ["threads/subscribe", { botId: b.botId, cursor: -1 }],
      ["threads/subscribe", { botId: a.botId, threadId: b.threadId, cursor: -1 }],
      ["threads/send", { botId: a.botId, threadId: b.threadId, text, clientNonce: ghostId() }],
      ["koalaChats/open", { threadId: b.threadId }],
      ["koalaChats/sharing", { threadId: b.threadId }],
      ["koalaChats/traces", { threadId: b.threadId }],
      ["koalaChats/rename", { threadId: b.threadId, title: text }],
      ["koalaChats/list", { botId: b.botId }],
      ["personCalls/list", { threadId: b.threadId, messageIds: [b.messageId] }],
      ["koalaChecks/draft", { messageId: b.messageId }],
      // Johnny's cases.
      ["koalaJohnny/answer", { id: b.johnnyCaseId, text }],
      ["koalaJohnny/write", { chatId: b.threadId, text }],
      ["koalaJohnny/enable", { botId: b.botId }],
      // Practices, their sources, facts and episodes.
      ["practices/candidates", { practiceId: b.practiceId }],
      ["practices/bindChat", { practiceId: b.practiceId, threadId: a.threadId }],
      ["practices/setArchived", { practiceId: b.practiceId, archived: true }],
      ["practiceSources/list", { practiceId: b.practiceId }],
      ["practiceSources/passages", { versionId: b.sourceVersionId }],
      ["practiceSources/file", { versionId: b.sourceVersionId }],
      ["practiceFacts/list", { practiceId: b.practiceId }],
      ["practiceFacts/current", { practiceId: b.practiceId }],
      ["practiceFacts/conflicts", { practiceId: b.practiceId }],
      ["practiceFacts/derivations", { practiceId: b.practiceId }],
      ["practiceFacts/confirm", { factId: b.factId }],
      ["practiceEpisodes/list", { practiceId: b.practiceId }],
      ["practiceChat/messages", { practiceId: b.practiceId }],
      ["practiceChat/documents", { practiceId: b.practiceId }],
      ["practiceChat/download", { practiceId: b.practiceId, versionId: b.sourceVersionId }],
      // Calls whose input the generator cannot build, by hand.
      ["koalaChecks/update", { checkId: b.checkId, situation: text }],
      ["groups/create", { name: text, botIds: [a.botId, b.botId] }],
      [
        "routines/create",
        { botId: b.botId, name: text, prompt: text, crons: ["0 9 * * 1"], timezone: "UTC" },
      ],
      ["agentSkills/update", { skillId: b.agentSkillId, description: text }],
      // Exports.
      ["export/bot", { botId: b.botId }],
      // Decisions, procedure versions and lessons nobody in A sees.
      ["koalaApprovals/revoke", { approvalId: ghostId() }],
      ["koalaProcedures/decide", { versionId: ghostId(), approve: true }],
      ["koalaProcedures/restore", { versionId: ghostId() }],
      ["koalaLessons/reject", { lessonId: ghostId() }],
      // The agent's computer: files, screen and terminal.
      ["computer/files", { botId: b.botId, path: "/" }],
      ["computer/readFile", { botId: b.botId, path: b.computerPath }],
      ["computer/downloadFile", { botId: b.botId, path: b.computerPath }],
      ["computer/uploadFile", { botId: b.botId, path: b.computerPath, contentBase64: "" }],
      ["computer/preview", { botId: b.botId }],
      ["computer/screenUrl", { botId: b.botId }],
      ["computer/terminalUrl", { botId: b.botId }],
      ["computer/status", { botId: b.botId }],
    ];
    if (b.passageId) calls.push(["practiceSources/cite", { passageId: b.passageId }]);
    const wrong: string[] = [];
    for (const [path, input] of calls) {
      const reply = await answer(people.anna, path, input, people.anna.spaceId);
      const found = leaksIn(reply, input, foreign, markerB);
      if (reply.status !== 404 || found.length)
        wrong.push(
          `${path} ${JSON.stringify(input).slice(0, 80)}: ${reply.status} ${reply.text.slice(0, 120)} ${found.join(",")}`,
        );
    }
    expect(wrong).toEqual([]);
    // The audit export of Anna's company never holds B's events, even filtered by B's space.
    const audit = await handles.app.request(
      `/api/audit-events/export?spaceId=${encodeURIComponent(b.spaceId!)}`,
      { headers: { origin, cookie: people.anna.cookie } },
    );
    const auditText = await audit.text();
    expect(auditText).not.toContain(b.spaceId!);
    expect(auditText.toLowerCase()).not.toContain(markerB);
  }, 300_000);

  it("answers 404 to a colleague for each part of a person's private chat", async () => {
    const a = own;
    const chat = { botId: a.botId, threadId: a.threadId };
    const calls: Array<[string, Record<string, unknown>]> = [
      ["koalaChats/open", { threadId: a.threadId }],
      ["koalaChats/sharing", { threadId: a.threadId }],
      ["koalaChats/traces", { threadId: a.threadId }],
      ["koalaChats/rename", { threadId: a.threadId, title: text }],
      ["threads/get", chat],
      ["threads/head", chat],
      ["threads/messages", chat],
      ["threads/subscribe", { ...chat, cursor: -1 }],
      ["threads/send", { ...chat, text, clientNonce: ghostId() }],
      ["threads/markRead", chat],
      ["artifacts/get", { ...chat, artifactId: a.artifactId }],
      ["artifacts/get", { botId: a.botId, artifactId: a.artifactId }],
      ["artifacts/getById", { artifactId: a.artifactId }],
      ["koalaDataLevels/document", { artifactId: a.artifactId }],
      ["personCalls/list", { threadId: a.threadId, messageIds: [a.messageId] }],
      ["koalaChecks/draft", { messageId: a.messageId }],
    ];
    const wrong: string[] = [];
    for (const [path, input] of calls) {
      const reply = await answer(people.bruno, path, input, people.anna.spaceId);
      const found = leaksIn(reply, input, privateBook(own), markerA);
      if (reply.status !== 404 || found.length)
        wrong.push(
          `${path} ${JSON.stringify(input).slice(0, 80)}: ${reply.status} ${reply.text.slice(0, 120)} ${found.join(",")}`,
        );
    }
    expect(wrong).toEqual([]);
    const lists: Array<[string, Record<string, unknown>]> = [
      ["koalaChats/list", { botId: a.botId }],
      ["artifacts/list", { botId: a.botId }],
      ["artifacts/listSpace", {}],
      ["search/query", { q: markerA }],
      // A message of another chat is ignored: the page is the chat Bruno already sees.
      ["threads/messages", { botId: a.botId, around: { messageId: a.messageId } }],
    ];
    for (const [path, input] of lists) {
      const reply = await answer(people.bruno, path, input, people.anna.spaceId);
      expect(reply.status, path).toBe(200);
      expect(leaksIn(reply, input, privateBook(own), `Chat privata ${markerA}`), path).toEqual([]);
      expect(reply.text, path).not.toContain(`Messaggio privato ${markerA}`);
      expect(reply.text, path).not.toContain(`${markerA}.txt`);
    }
  }, 300_000);
});
