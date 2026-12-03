import { createHash, randomUUID } from "node:crypto";
import type { KoalaDataLevel } from "@rakazo/contracts";
import { koalaMaxDataLevel, SharedProcedureFiles } from "@rakazo/contracts";
import { ClientError, selectableMessageText } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import { koalaCompanyRole } from "./koala-access.js";
import { koalaTeamMembers, koalaUsesAgents } from "./koala-agent-teams.js";
import { koalaArtifactsDataLevel } from "./koala-data-levels.js";
import { proposeKoalaProcedure } from "./koala-procedures.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";

import { readMessageBlocks } from "./threads/message-blocks.js";

type Scope = { spaceId: string; userId: string; botId?: string; runId?: string };
type Db = Pick<PrismaClient, "$queryRaw">;
type Row = {
  id: string;
  spaceId: string;
  teamId: string | null;
  authorId: string;
  kind: "extract" | "teaching";
  topic: string;
  topicKey: string;
  revision: number;
  withdrawnAt: Date | null;
  updatedAt: Date;
  level: KoalaDataLevel;
};
type Version = {
  id: string;
  entryId: string;
  revision: number;
  editor: string;
  body: string;
  event: "shared" | "corrected" | "withdrawn";
  createdAt: Date;
};
type File = { id: string; entryId: string; name: string; mimeType: string; bytes: number };
type Share = {
  messageId: string;
  skillId?: string;
  text: string;
  topic: string;
  teamId: string | null;
  kind: "extract" | "teaching";
  attachmentIds: string[];
  confirmed: true;
};
const hidden = () => new ClientError("NOT_FOUND", "Questa voce non è disponibile.");
const conflict = () =>
  new ClientError("CONFLICT", "La voce è cambiata. Rileggila prima di confermare.");
async function internal(db: Db, s: Scope) {
  const [row] = await db.$queryRaw<
    { ok: boolean }[]
  >`SELECT koala_levels_internal_member(${s.spaceId},${s.userId}) AS ok`;
  return row?.ok === true;
}
async function audience(db: Db, s: Scope, team: string | null) {
  if (!(await internal(db, s))) return false;
  const members = team ? await koalaTeamMembers(db, team) : [];
  if (
    team &&
    (!members.length ||
      !(await koalaUsesAgents(
        db,
        s,
        s.userId,
        members.map((x) => x.id),
      )))
  )
    return false;
  if (!s.runId) return !s.botId;
  const rows = await db.$queryRaw<{ person: string; internal: boolean; bot: string }[]>`
    WITH RECURSIVE chain AS (SELECT r.id,r."botId",r."threadId",r."delegatedFromRunId",ARRAY[r.id] AS path
      FROM runs r WHERE r.id=${s.runId} AND r."userId"=${s.userId} AND r."botId"=${s.botId} AND r."spaceId"=${s.spaceId}
      UNION ALL SELECT p.id,p."botId",p."threadId",p."delegatedFromRunId",c.path||p.id FROM chain c JOIN runs p
        ON p.id=c."delegatedFromRunId" AND p."spaceId"=${s.spaceId} WHERE cardinality(c.path)<16 AND NOT p.id=ANY(c.path))
    SELECT a.person,(a.internal AND COALESCE((koala_effective_bot_access(c."botId",a.person)->'boundaries'->>'memory')::boolean,false)) AS internal,c."botId" AS bot FROM chain c CROSS JOIN LATERAL koala_levels_audience(${s.spaceId},c."threadId") a
    WHERE EXISTS (SELECT 1 FROM chain WHERE "delegatedFromRunId" IS NULL)`;
  if (!rows.length || !rows.some((r) => r.person === s.userId) || rows.some((r) => !r.internal))
    return false;
  if (!team) return true;
  if (rows.some((r) => !members.some((b) => b.id === r.bot))) return false;
  for (const person of new Set(rows.map((r) => r.person)))
    if (
      !(await koalaUsesAgents(
        db,
        s,
        person,
        members.map((b) => b.id),
      ))
    )
      return false;
  return true;
}
async function authorizedTeam(db: Db, s: Scope, team: string | null) {
  if (team) {
    const [valid] = await db.$queryRaw<
      { ok: boolean }[]
    >`SELECT EXISTS (SELECT 1 FROM koala_agent_teams WHERE id=${team} AND "spaceId"=${s.spaceId}) AS ok`;
    if (!valid?.ok) return false;
  }
  return audience(db, s, team);
}
export async function koalaSharedKnowledge(db: PrismaClient, s: Scope, forPrompt = false) {
  return koalaUseMetadata(db, async () => {
    if (!(await internal(db, s))) return [];
    const rows = await db.$queryRaw<
      Row[]
    >`SELECT * FROM koala_shared_knowledge WHERE "spaceId"=${s.spaceId}
      ORDER BY "updatedAt" DESC,id DESC`;
    const role = forPrompt ? null : await koalaCompanyRole(db, s);
    const manager = role === "owner" || role === "companyAdmin";
    const seen = new Set<string>();
    const allowed = new Map<string | null, boolean>();
    const entries = [];
    for (const row of rows) {
      if (!allowed.has(row.teamId))
        allowed.set(row.teamId, await authorizedTeam(db, s, row.teamId));
      if (
        !allowed.get(row.teamId) ||
        (row.withdrawnAt && (forPrompt || (s.userId !== row.authorId && !manager)))
      )
        continue;
      const key = JSON.stringify([row.teamId, row.topicKey]);
      const teaching = row.kind === "teaching";
      const current = !row.withdrawnAt && (!teaching || !seen.has(key));
      if (teaching && !row.withdrawnAt) seen.add(key);
      if (forPrompt && !current) continue;
      const versions = await db.$queryRaw<
        Version[]
      >`SELECT * FROM koala_shared_versions WHERE "entryId"=${row.id}
        AND (${!forPrompt} OR revision=${row.revision}) ORDER BY revision DESC`;
      const history = await Promise.all(
        versions.map(async (v) => ({
          revision: v.revision,
          editor: v.editor,
          event: v.event,
          body: await koalaText(db, "koala_shared_versions", v.id, s.spaceId).open("body", v.body),
          createdAt: v.createdAt.toISOString(),
        })),
      );
      const files =
        forPrompt || row.withdrawnAt
          ? []
          : await db.$queryRaw<
              File[]
            >`SELECT id,"entryId",name,"mimeType",bytes FROM koala_shared_attachments WHERE "entryId"=${row.id} ORDER BY id`;
      const others =
        row.kind === "teaching" &&
        rows.some(
          (other) =>
            other.id !== row.id &&
            other.kind === "teaching" &&
            other.topicKey === row.topicKey &&
            other.teamId === row.teamId &&
            !other.withdrawnAt,
        );
      entries.push({
        id: row.id,
        teamId: row.teamId,
        kind: row.kind,
        topic: await koalaText(db, "koala_shared_knowledge", row.id, s.spaceId).open(
          "topic",
          row.topic,
        ),
        body: row.withdrawnAt ? "" : (history[0]?.body ?? ""),
        revision: row.revision,
        updatedAt: row.updatedAt.toISOString(),
        current,
        conflict: others,
        canEdit: !forPrompt && !row.withdrawnAt && (s.userId === row.authorId || manager),
        canWithdraw: !forPrompt && !row.withdrawnAt && s.userId === row.authorId,
        withdrawn: Boolean(row.withdrawnAt),
        level: row.level,
        history,
        files: await Promise.all(
          files.map(async (f) => ({
            ...f,
            name: await koalaText(db, "koala_shared_attachments", f.id, s.spaceId).open(
              "name",
              f.name,
            ),
          })),
        ),
      });
    }
    return entries;
  });
}
async function managerOf(db: Db, s: Scope) {
  const role = await koalaCompanyRole(db, s);
  return role === "owner" || role === "companyAdmin";
}
async function audit(
  tx: Prisma.TransactionClient,
  s: Scope,
  event: string,
  id: string,
  revision: number,
) {
  await tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target,details)
    SELECT "organizationId",${s.userId},${event},${id},jsonb_build_object('version',${revision}::int) FROM spaces WHERE id=${s.spaceId}`;
}
async function version(
  tx: Prisma.TransactionClient,
  s: Scope,
  id: string,
  number: number,
  body: string,
  event: Version["event"],
) {
  const key = randomUUID();
  await tx.$executeRaw`INSERT INTO koala_shared_versions (id,"entryId",revision,body,editor,event)
    VALUES (${key},${id},${number},${await koalaText(tx, "koala_shared_versions", key, s.spaceId).seal("body", body)},${s.userId},${event})`;
  await audit(tx, s, "knowledge." + event, id, number);
}
async function source(tx: Prisma.TransactionClient, s: Scope, input: Share) {
  const [owned] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT t.id FROM threads t JOIN koala_chats c ON c."threadId"=t.id
    JOIN messages m ON m."threadId"=t.id WHERE m.id=${input.messageId} AND c.kind='personal'
    AND koala_approval_person(t."spaceId") AND c."ownerUserId"=${s.userId} AND t."spaceId"=${s.spaceId} FOR SHARE OF t,m`;
  if (!owned || !input.confirmed || !(await internal(tx, s))) throw hidden();
  const msg = await tx.message.findUniqueOrThrow({
    where: { id: input.messageId },
    select: { id: true, blocks: true, runId: true },
  });
  const { blocks, intact } = readMessageBlocks(msg);
  if (!intact) throw hidden();
  if (!input.text.trim() || !selectableMessageText({ blocks }).includes(input.text))
    throw new ClientError("BAD_REQUEST", "Seleziona un estratto presente nel messaggio.");
  const ids = new Set(
    blocks.flatMap((b) =>
      (b.kind === "image" || b.kind === "file") && typeof b.artifactId === "string"
        ? [b.artifactId]
        : [],
    ),
  );
  if (input.attachmentIds.some((id) => !ids.has(id))) throw hidden();
  return msg.runId;
}
export async function shareKoalaKnowledge(
  db: PrismaClient,
  s: Scope,
  input: Share,
  maxBytes: number,
  getBytes: (key: string) => Promise<Uint8Array>,
) {
  const ids = [...new Set(input.attachmentIds)];
  const files = await runAsTenant(s, () =>
    db.$transaction(async (tx) => {
      await source(tx, s, input);
      return tx.artifact.findMany({
        where: { id: { in: ids }, spaceId: s.spaceId },
        select: { id: true, storageKey: true, hash: true, name: true, mimeType: true, size: true },
      });
    }),
  );
  if (files.length !== ids.length) throw hidden();
  if (files.reduce((sum, file) => sum + file.size, 0) > maxBytes)
    throw new ClientError("BAD_REQUEST", "Gli allegati selezionati superano il limite di invio.");
  const prepared: Array<(typeof files)[number] & { bytes: Uint8Array }> = [];
  for (const f of files) {
    const bytes = await getBytes(f.storageKey);
    if (bytes.byteLength !== f.size || createHash("sha256").update(bytes).digest("hex") !== f.hash)
      throw hidden();
    prepared.push({ ...f, bytes });
  }
  return runAsTenant(s, () =>
    db.$transaction(async (tx) => {
      const sourceRun = await source(tx, s, input);
      const currentFiles = await tx.artifact.findMany({
        where: { spaceId: s.spaceId, id: { in: ids } },
        select: { id: true, hash: true, storageKey: true },
      });
      if (
        !prepared.every((file) =>
          currentFiles.some(
            (row) =>
              row.id === file.id && row.hash === file.hash && row.storageKey === file.storageKey,
          ),
        )
      )
        throw hidden();
      if (!(await koalaUseMetadata(tx, () => authorizedTeam(tx, s, input.teamId)))) throw hidden();
      if (input.kind === "teaching") {
        const office = await tx.space.findUniqueOrThrow({
          where: { id: s.spaceId },
          select: { organizationId: true },
        });
        const skill = await tx.agentSkill.findFirst({
          where: {
            organizationId: office.organizationId,
            source: "user",
            ...(input.skillId
              ? { id: input.skillId }
              : { name: { equals: input.topic.trim(), mode: "insensitive" } }),
          },
          select: { id: true, name: true, description: true, content: true, files: true },
        });
        if (input.skillId && !skill) throw hidden();
        if (skill) {
          const files: Record<string, string> = { ...SharedProcedureFiles.parse(skill.files) };
          for (const file of prepared) {
            try {
              Object.defineProperty(files, file.name, {
                value: new TextDecoder("utf-8", { fatal: true }).decode(file.bytes),
                enumerable: true,
                configurable: true,
              });
            } catch {
              throw new ClientError(
                "BAD_REQUEST",
                "Le procedure accettano solo allegati di testo leggibili.",
              );
            }
          }
          if (!SharedProcedureFiles.safeParse(files).success)
            throw new ClientError("BAD_REQUEST", "Gli allegati superano i limiti delle procedure.");
          const content = skill.content + "\n\n" + input.text;
          if (content.length > 100000)
            throw new ClientError(
              "BAD_REQUEST",
              "La procedura con il nuovo estratto supera il limite di testo.",
            );
          const id = await proposeKoalaProcedure(tx, s, {
            skillId: skill.id,
            name: skill.name,
            description: skill.description,
            content,
            files,
            change: "update",
          });
          return { id, proposed: true };
        }
      }
      return koalaUseMetadata(tx, async () => {
        const id = randomUUID();
        const topic = input.topic.trim();
        const topicKey =
          input.kind === "extract"
            ? id
            : createHash("sha256")
                .update(topic.normalize("NFC").toLocaleLowerCase("it"))
                .digest("hex");
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([s.spaceId, input.teamId, topicKey])},24))`;
        const [runLevel] = sourceRun
          ? await tx.$queryRaw<
              { level: KoalaDataLevel }[]
            >`SELECT koala_run_data_level(${sourceRun}) AS level`
          : [];
        const level = koalaMaxDataLevel([
          "privato",
          runLevel?.level,
          await koalaArtifactsDataLevel(tx, s.spaceId, ids),
        ]);
        await tx.$executeRaw`INSERT INTO koala_shared_knowledge(id,"spaceId","teamId","authorId",kind,topic,"topicKey",level)
        VALUES (${id},${s.spaceId},${input.teamId},${s.userId},${input.kind},${await koalaText(tx, "koala_shared_knowledge", id, s.spaceId).seal("topic", topic)},${topicKey},${level})`;
        await version(tx, s, id, 1, input.text, "shared");
        for (const f of prepared) {
          const key = randomUUID();
          const seal = koalaText(tx, "koala_shared_attachments", key, s.spaceId);
          await tx.$executeRaw`INSERT INTO koala_shared_attachments (id,"entryId",name,"mimeType",bytes,content)
          VALUES (${key},${id},${await seal.seal("name", f.name)},${f.mimeType},${f.size},${await seal.seal("content", Buffer.from(f.bytes).toString("base64"))})`;
        }
        return { id };
      });
    }),
  );
}
export function changeKoalaKnowledge(
  db: PrismaClient,
  s: Scope,
  input: { id: string; revision: number; text?: string; withdraw: boolean },
) {
  return runAsTenant(s, () =>
    db.$transaction(async (tx) => {
      const [access] = await tx.$queryRaw<
        { human: boolean }[]
      >`SELECT koala_approval_person(${s.spaceId}) AS human`;
      if (!access?.human) throw hidden();
      return koalaUseMetadata(tx, async () => {
        const [row] = await tx.$queryRaw<
          Row[]
        >`SELECT * FROM koala_shared_knowledge WHERE id=${input.id} AND "spaceId"=${s.spaceId} FOR UPDATE`;
        if (
          !row ||
          !(await authorizedTeam(tx, s, row.teamId)) ||
          (row.authorId !== s.userId && (input.withdraw || !(await managerOf(tx, s))))
        )
          throw hidden();
        if (row.revision !== input.revision || row.withdrawnAt) throw conflict();
        if (!input.withdraw && !input.text?.trim())
          throw new ClientError("BAD_REQUEST", "Inserisci il testo corretto.");
        await tx.$executeRaw`UPDATE koala_shared_knowledge SET revision=revision+1,"updatedAt"=clock_timestamp(),
      "withdrawnAt"=CASE WHEN ${input.withdraw} THEN clock_timestamp() ELSE NULL END WHERE id=${row.id}`;
        await version(
          tx,
          s,
          row.id,
          row.revision + 1,
          input.withdraw ? "" : input.text!,
          input.withdraw ? "withdrawn" : "corrected",
        );
        return { ok: true as const };
      });
    }),
  );
}
export function koalaKnowledgeAttachment(db: PrismaClient, s: Scope, entryId: string, id: string) {
  return runAsSystem("read a selected attachment from the published copy", () =>
    db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        Row[]
      >`SELECT * FROM koala_shared_knowledge WHERE id=${entryId} AND "spaceId"=${s.spaceId} AND "withdrawnAt" IS NULL FOR SHARE`;
      if (!row || !(await authorizedTeam(tx, s, row.teamId))) throw hidden();
      const [file] = await tx.$queryRaw<
        { content: string; name: string; mimeType: string }[]
      >`SELECT content,name,"mimeType" FROM koala_shared_attachments WHERE id=${id} AND "entryId"=${entryId}`;
      if (!file) throw hidden();
      const open = koalaText(tx, "koala_shared_attachments", id, s.spaceId);
      return {
        name: await open.open("name", file.name),
        mimeType: file.mimeType,
        base64: await open.open("content", file.content),
      };
    }),
  );
}
