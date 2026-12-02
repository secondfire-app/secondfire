import { createHash, randomUUID } from "node:crypto";
import type { KoalaDataLevel } from "@rakazo/contracts";
import type { KoalaSourcePassageText } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import { koalaChooseArtifactLevel } from "./koala-data-levels.js";
import type { KoalaMemoryWords } from "./koala-memory-words.js";
import { koalaIndexMemoryWords } from "./koala-memory-words.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 2 blocco B: sources of a practice, with versions and citable
 * passages. A new version never replaces an old one; a passage id always reopens that passage
 * of that version. The caller stores the encrypted file first and passes its storage key.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export const KOALA_SOURCE_CHANNELS = ["upload", "email", "web", "agent"] as const;
export type KoalaSourceChannel = (typeof KOALA_SOURCE_CHANNELS)[number];
export const KOALA_SOURCE_ORIGINS = ["person", "agent", "external"] as const;
export type KoalaSourceOrigin = (typeof KOALA_SOURCE_ORIGINS)[number];
export type KoalaSourceExtraction = "done" | "unsupported" | "failed";

export type KoalaSourceVersionInput = {
  practiceId: string;
  /** A new version of this source; absent for a new source. */
  sourceId?: string;
  /** Title of a new source; a new version keeps the source's title. */
  title?: string;
  file: { name: string; mimeType: string; bytes: Uint8Array; storageKey: string };
  documentDate?: string | null;
  channel: KoalaSourceChannel;
  origin: KoalaSourceOrigin;
  broughtByName: string;
  extraction: KoalaSourceExtraction;
  passages: readonly KoalaSourcePassageText[];
  /** Koala fork, livelli: the level a person chose at upload. Absent: the version is Privato. */
  level?: KoalaDataLevel;
};

export type KoalaSourcePassageRef = { id: string; ordinal: number; locator: string };
export type KoalaSourceVersionAdded = {
  sourceId: string;
  versionId: string;
  version: number;
  artifactId: string;
  passages: KoalaSourcePassageRef[];
};

export type KoalaSourceVersionView = {
  id: string;
  version: number;
  fileName: string;
  mimeType: string;
  size: number;
  documentDate: string | null;
  receivedAt: Date;
  broughtByName: string;
  channel: KoalaSourceChannel;
  origin: KoalaSourceOrigin;
  extraction: KoalaSourceExtraction;
  revokedAt: Date | null;
  passageCount: number;
};
export type KoalaSourceView = {
  id: string;
  practiceId: string;
  title: string;
  createdAt: Date;
  revokedAt: Date | null;
  versions: KoalaSourceVersionView[];
};

/** What a citation reopens: one passage of one version, with where it came from. */
export type KoalaCitation = {
  passageId: string;
  practiceId: string;
  sourceId: string;
  sourceTitle: string;
  versionId: string;
  version: number;
  documentDate: string | null;
  receivedAt: Date;
  broughtByName: string;
  origin: KoalaSourceOrigin;
  ordinal: number;
  locator: string;
  text: string;
  textSha256: string;
};

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala source|koala practice|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso", true);
  throw error;
}

const cleanTitle = (value: string) => {
  const title = value.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!title) throw new KoalaPracticeError("BAD_REQUEST", "Titolo della fonte mancante");
  return title;
};

async function insertPassages(
  tx: Tx,
  scope: KoalaPracticeScope,
  ids: { practiceId: string; sourceId: string; versionId: string },
  passages: readonly KoalaSourcePassageText[],
): Promise<KoalaSourcePassageRef[]> {
  const refs: KoalaSourcePassageRef[] = [];
  for (let start = 0; start < passages.length; start += 400) {
    const words: KoalaMemoryWords[] = [];
    const rows = await Promise.all(
      passages.slice(start, start + 400).map(async (passage) => {
        const id = randomUUID();
        refs.push({ id, ordinal: passage.ordinal, locator: passage.locator });
        words.push({ kind: "passage", id, text: passage.text });
        const text = await koalaText(tx, "koala_source_passages", id, scope.spaceId).seal(
          "text",
          passage.text,
        );
        return Sql.sql`(${id}, ${scope.spaceId}, ${ids.practiceId}, ${ids.sourceId}, ${ids.versionId},
          ${passage.ordinal}, ${passage.locator.slice(0, 200)}, ${text}, ${sha256(passage.text)})`;
      }),
    );
    await tx.$executeRaw`INSERT INTO koala_source_passages
      (id, "spaceId", "practiceId", "sourceId", "versionId", ordinal, locator, text, "textSha256")
      VALUES ${Sql.join(rows)}`;
    await koalaIndexMemoryWords(tx, scope.spaceId, ids.practiceId, words);
  }
  return refs.sort((a, b) => a.ordinal - b.ordinal);
}

/**
 * A new source, or a new version of one, in a single transaction: the file row, the version
 * and its passages. The database refuses whoever may not contribute to the practice.
 */
export function addKoalaSourceVersion(
  db: Db,
  scope: KoalaPracticeScope,
  input: KoalaSourceVersionInput,
): Promise<KoalaSourceVersionAdded> {
  if (input.documentDate && !DATE.test(input.documentDate))
    throw new KoalaPracticeError("BAD_REQUEST", "Data del documento non valida");
  const fileName =
    input.file.name
      .replace(/[\\/\0]/g, "_")
      .trim()
      .slice(0, 255) || "documento";
  return db.$transaction(async (tx) => {
    try {
      let sourceId = input.sourceId;
      if (sourceId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala_source:${sourceId}`}))`;
        const [source] = await tx.$queryRaw<{ revokedAt: Date | null }[]>`
          SELECT "revokedAt" FROM koala_sources WHERE id = ${sourceId} AND "practiceId" = ${input.practiceId}`;
        if (!source) throw new KoalaPracticeError("NOT_FOUND", "Fonte non trovata");
        if (source.revokedAt) throw new KoalaPracticeError("BAD_REQUEST", "La fonte è revocata");
      } else {
        sourceId = randomUUID();
        await tx.$executeRaw`INSERT INTO koala_sources (id, "spaceId", "practiceId", title, "createdByUserId")
          VALUES (${sourceId}, ${scope.spaceId}, ${input.practiceId},
            ${await koalaText(tx, "koala_sources", sourceId, scope.spaceId).seal("title", cleanTitle(input.title ?? fileName))},
            ${scope.userId})`;
      }
      const [counter] = await tx.$queryRaw<{ next: number }[]>`
        SELECT COALESCE(max(version), 0)::int + 1 AS next FROM koala_source_versions WHERE "sourceId" = ${sourceId}`;
      const next = counter?.next ?? 1;
      const artifactId = randomUUID();
      const digest = sha256(input.file.bytes);
      await tx.$executeRaw`INSERT INTO artifacts
          (id, "spaceId", "userId", name, "mimeType", size, hash, "storageKey", standalone, version)
        VALUES (${artifactId}, ${scope.spaceId}, ${scope.userId}, ${fileName}, ${input.file.mimeType},
          ${input.file.bytes.byteLength}, ${digest}, ${input.file.storageKey}, true, 1)`;
      const versionId = randomUUID();
      await tx.$executeRaw`INSERT INTO koala_source_versions
          (id, "spaceId", "practiceId", "sourceId", version, "artifactId", "fileName", "mimeType", size,
           sha256, "documentDate", "broughtByUserId", "broughtByName", channel, origin, extraction)
        VALUES (${versionId}, ${scope.spaceId}, ${input.practiceId}, ${sourceId}, ${next}, ${artifactId},
          ${fileName}, ${input.file.mimeType}, ${input.file.bytes.byteLength}, ${digest},
          ${input.documentDate ?? null}::date, ${scope.userId}, ${input.broughtByName.slice(0, 200)},
          ${input.channel}, ${input.origin}, ${input.extraction})`;
      // Only a person who brings the file chooses its level; the database checks it is them.
      // Koala fork, chat di pratica: the consultant's own upload (external, by upload) too.
      if (
        input.level &&
        (input.origin === "person" || (input.origin === "external" && input.channel === "upload"))
      )
        await koalaChooseArtifactLevel(tx, scope, artifactId, input.level);
      const passages = await insertPassages(
        tx,
        scope,
        { practiceId: input.practiceId, sourceId, versionId },
        input.passages,
      );
      return { sourceId, versionId, version: next, artifactId, passages };
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

type VersionRow = Omit<KoalaSourceVersionView, "size"> & {
  size: bigint | number;
  sourceId: string;
};

export async function listKoalaSources(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaSourceView[]> {
  const sources = await db.$queryRaw<
    Array<Omit<KoalaSourceView, "versions"> & { spaceId: string }>
  >`SELECT id, "spaceId", "practiceId", title, "createdAt", "revokedAt" FROM koala_sources
    WHERE "practiceId" = ${practiceId} AND "spaceId" = ${scope.spaceId}
    ORDER BY "createdAt", id`;
  if (!sources.length) return [];
  const versions = await db.$queryRaw<VersionRow[]>`
    SELECT v.id, v."sourceId", v.version, v."fileName", v."mimeType", v.size,
      to_char(v."documentDate", 'YYYY-MM-DD') AS "documentDate", v."receivedAt", v."broughtByName",
      v.channel, v.origin, v.extraction, v."revokedAt",
      (SELECT count(*)::int FROM koala_source_passages p WHERE p."versionId" = v.id) AS "passageCount"
    FROM koala_source_versions v
    WHERE v."sourceId" IN (${Sql.join(sources.map((s) => s.id))})
    ORDER BY v."sourceId", v.version`;
  return Promise.all(
    sources.map(async ({ spaceId, ...source }) => ({
      ...source,
      title: await koalaText(db, "koala_sources", source.id, spaceId).open("title", source.title),
      versions: versions
        .filter((version) => version.sourceId === source.id)
        .map(({ sourceId: _source, size, ...version }) => ({ ...version, size: Number(size) })),
    })),
  );
}

type CitationRow = Omit<KoalaCitation, "text" | "sourceTitle"> & {
  spaceId: string;
  text: string;
  sourceTitle: string;
};
const CITATION_SELECT = Sql.sql`SELECT p.id AS "passageId", p."spaceId", p."practiceId", p."sourceId",
    s.title AS "sourceTitle", p."versionId", v.version, to_char(v."documentDate", 'YYYY-MM-DD') AS "documentDate",
    v."receivedAt", v."broughtByName", v.origin, p.ordinal, p.locator, p.text, p."textSha256"
  FROM koala_source_passages p
    JOIN koala_source_versions v ON v.id = p."versionId"
    JOIN koala_sources s ON s.id = p."sourceId"`;

async function openCitation(db: Tx, row: CitationRow): Promise<KoalaCitation> {
  const { spaceId, ...rest } = row;
  const text = await koalaText(db, "koala_source_passages", row.passageId, spaceId).open(
    "text",
    row.text,
  );
  if (sha256(text) !== row.textSha256)
    throw new Error(`koala source: passage ${row.passageId} does not match its digest`);
  return {
    ...rest,
    text,
    sourceTitle: await koalaText(db, "koala_sources", row.sourceId, spaceId).open(
      "title",
      row.sourceTitle,
    ),
  };
}

/** Reopens a citation, or null when it is not readable here (other practice, revoked, unknown). */
export async function openKoalaCitation(
  db: Tx,
  scope: KoalaPracticeScope,
  passageId: string,
): Promise<KoalaCitation | null> {
  const [row] = await db.$queryRaw<CitationRow[]>`${CITATION_SELECT}
    WHERE p.id = ${passageId} AND p."spaceId" = ${scope.spaceId}`;
  return row ? openCitation(db, row) : null;
}

export async function listKoalaPassages(
  db: Tx,
  scope: KoalaPracticeScope,
  versionId: string,
): Promise<KoalaCitation[]> {
  const rows = await db.$queryRaw<CitationRow[]>`${CITATION_SELECT}
    WHERE p."versionId" = ${versionId} AND p."spaceId" = ${scope.spaceId}
    ORDER BY p.ordinal LIMIT 5000`;
  return Promise.all(rows.map((row) => openCitation(db, row)));
}

/**
 * Readable passages of a practice that meet `where` (on `p`, `v` and `s`), opened and checked
 * against their digest. Memoria fase 3: the search chain finds passages through this.
 */
export async function koalaPracticeCitationsWhere(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  where: Sql.Sql,
  limit = 200,
): Promise<KoalaCitation[]> {
  const rows = await db.$queryRaw<CitationRow[]>`${CITATION_SELECT}
    WHERE p."practiceId" = ${practiceId} AND p."spaceId" = ${scope.spaceId} AND ${where}
    ORDER BY p."sourceId", v.version, p.ordinal LIMIT ${limit}`;
  return Promise.all(rows.map((row) => openCitation(db, row)));
}

/** Versions of the practice's sources this context reads: number and arrival, per source. */
export async function koalaPracticeSourceVersions(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<Array<{ sourceId: string; versionId: string; version: number; receivedAt: Date }>> {
  return db.$queryRaw`SELECT v."sourceId", v.id AS "versionId", v.version, v."receivedAt"
    FROM koala_source_versions v
    WHERE v."practiceId" = ${practiceId} AND v."spaceId" = ${scope.spaceId}
    ORDER BY v."sourceId", v.version`;
}

/** The readable passages of a practice, for an agent that compares or answers. */
export async function listKoalaPracticePassages(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  options: { sourceId?: string } = {},
): Promise<KoalaCitation[]> {
  const rows = await db.$queryRaw<CitationRow[]>`${CITATION_SELECT}
    WHERE p."practiceId" = ${practiceId} AND p."spaceId" = ${scope.spaceId}
      ${options.sourceId ? Sql.sql`AND p."sourceId" = ${options.sourceId}` : Sql.empty}
    ORDER BY p."sourceId", v.version, p.ordinal LIMIT 5000`;
  return Promise.all(rows.map((row) => openCitation(db, row)));
}

/**
 * Where the file of a readable version is stored. Null when this context may not read it.
 * Source files are hidden from every ordinary file path, so after the practice check the
 * storage key is read with one narrow system query.
 */
/**
 * Koala fork, altro spazio (21/11/2026): whether this person reads a source version, so a version
 * of another space or of a practice they are not in is «not found» rather than an empty list.
 */
export async function koalaSourceVersionReadable(
  db: Tx,
  scope: KoalaPracticeScope,
  versionId: string,
): Promise<boolean> {
  const [version] = await db.$queryRaw<{ id: string }[]>`SELECT v.id FROM koala_source_versions v
    WHERE v.id = ${versionId} AND v."spaceId" = ${scope.spaceId}
      AND v.id IN (SELECT koala_source_readable_versions())`;
  return Boolean(version);
}

export async function koalaSourceFile(
  db: Tx,
  scope: KoalaPracticeScope,
  versionId: string,
  chat?: { practiceId: string; consultant: boolean },
): Promise<{ storageKey: string; fileName: string; mimeType: string; sha256: string } | null> {
  if (chat?.consultant) {
    const [file] = await db.$queryRaw<
      { storageKey: string; fileName: string; mimeType: string; sha256: string }[]
    >`
      SELECT * FROM koala_consultant_chat_file(${chat.practiceId}, ${versionId})`;
    return file ?? null;
  }
  const [version] = await db.$queryRaw<
    { artifactId: string; fileName: string; mimeType: string; sha256: string }[]
  >`SELECT v."artifactId", v."fileName", v."mimeType", v.sha256 FROM koala_source_versions v
    WHERE v.id = ${versionId} AND v."spaceId" = ${scope.spaceId}
      AND (${chat?.practiceId ?? null}::text IS NULL OR v."practiceId"=${chat?.practiceId ?? null})
      AND v.id IN (SELECT koala_source_readable_versions())`;
  if (!version) return null;
  const [file] = await runAsSystem(
    "koala sources: storage key of a readable source file",
    () =>
      db.$queryRaw<{ storageKey: string }[]>`SELECT "storageKey" FROM artifacts
      WHERE id = ${version.artifactId} AND "spaceId" = ${scope.spaceId}`,
  );
  if (!file) return null;
  return {
    storageKey: file.storageKey,
    fileName: version.fileName,
    mimeType: version.mimeType,
    sha256: version.sha256,
  };
}
