import type { KoalaDataLevel } from "@rakazo/contracts";
import { koalaDataLevel, koalaMaxDataLevel } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, livelli di riservatezza (20/11/2026). The level of a file is a row of
 * koala_artifact_levels; no row means nobody chose it and the file is Privato. The database
 * decides who may choose or change it (the uploader, the owner, the company administrators,
 * always in person) and writes every choice and change as an event with name and time.
 */
type Raw = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Actor = { spaceId: string; userId: string };

export class KoalaDataLevelError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "FORBIDDEN",
    message: string,
  ) {
    super(message);
  }
}

export type KoalaDocumentLevel = {
  artifactId: string;
  level: KoalaDataLevel;
  chosen: boolean;
  canChange: boolean;
  events: Array<{
    fromLevel: KoalaDataLevel | null;
    toLevel: KoalaDataLevel;
    actorName: string;
    createdAt: Date;
  }>;
};

export type KoalaLevelRule = {
  level: KoalaDataLevel;
  providers: string[] | null;
  euOnly: boolean;
  updatedAt: Date;
};

/** The choice made at upload, in the transaction that stores the file, by its uploader. */
export async function koalaChooseArtifactLevel(
  db: Raw,
  actor: Actor,
  artifactId: string,
  level: KoalaDataLevel,
) {
  await db.$executeRaw`INSERT INTO koala_artifact_levels ("artifactId", "spaceId", level, "uploadedByUserId")
    VALUES (${artifactId}, ${actor.spaceId}, ${level}, ${actor.userId})`;
}

async function levelRow(db: Raw, artifactId: string) {
  const [row] = await db.$queryRaw<
    Array<{ visible: boolean; level: string | null; uploader: string | null; mine: boolean }>
  >`SELECT koala_level_artifact_visible(${artifactId}) AS visible,
      (SELECT l.level FROM koala_artifact_levels l WHERE l."artifactId" = ${artifactId}) AS level,
      (SELECT l."uploadedByUserId" FROM koala_artifact_levels l WHERE l."artifactId" = ${artifactId}) AS uploader,
      koala_level_artifact_uploader(${artifactId}) = NULLIF(current_setting('app.user_id', true), '') AS mine`;
  if (!row?.visible) throw new KoalaDataLevelError("NOT_FOUND", "Documento non trovato");
  return row;
}

async function canChange(db: Raw, actor: Actor, row: Awaited<ReturnType<typeof levelRow>>) {
  const [allowed] = await db.$queryRaw<Array<{ ok: boolean }>>`
    SELECT koala_approval_person(${actor.spaceId})
      AND (koala_space_manager_user(${actor.spaceId}, ${actor.userId})
        OR ${row.level === null ? Boolean(row.mine) : row.uploader === actor.userId}) AS ok`;
  return Boolean(allowed?.ok);
}

/** The level of a file this person sees, whether they may change it, and its history. */
export async function koalaDocumentLevel(
  db: Raw,
  actor: Actor,
  artifactId: string,
): Promise<KoalaDocumentLevel> {
  const row = await levelRow(db, artifactId);
  const events = await db.$queryRaw<
    Array<{ fromLevel: string | null; toLevel: string; actorName: string; createdAt: Date }>
  >`SELECT "fromLevel", "toLevel", "actorName", "createdAt" FROM koala_artifact_level_events
    WHERE "artifactId" = ${artifactId} ORDER BY "createdAt" DESC, id LIMIT 50`;
  return {
    artifactId,
    level: koalaDataLevel(row.level),
    chosen: row.level !== null,
    canChange: await canChange(db, actor, row),
    events: events.map((event) => ({
      fromLevel: event.fromLevel ? koalaDataLevel(event.fromLevel) : null,
      toLevel: koalaDataLevel(event.toLevel),
      actorName: event.actorName,
      createdAt: event.createdAt,
    })),
  };
}

/**
 * Changes the level of a file: its uploader, the owner or an administrator, in person. A file
 * nobody labelled gets its first row here, naming its uploader only when that is this person.
 */
export async function koalaChangeDocumentLevel(
  db: Raw,
  actor: Actor,
  artifactId: string,
  level: KoalaDataLevel,
): Promise<KoalaDocumentLevel> {
  const row = await levelRow(db, artifactId);
  if (!(await canChange(db, actor, row)))
    throw new KoalaDataLevelError(
      "FORBIDDEN",
      "Solo chi ha caricato il documento, il titolare o un amministratore può cambiare il livello",
    );
  if (row.level === null) {
    await db.$executeRaw`INSERT INTO koala_artifact_levels ("artifactId", "spaceId", level, "uploadedByUserId")
      VALUES (${artifactId}, ${actor.spaceId}, ${level}, ${row.mine ? actor.userId : null})`;
  } else {
    const changed = await db.$executeRaw`UPDATE koala_artifact_levels SET level = ${level}
      WHERE "artifactId" = ${artifactId}`;
    if (changed !== 1)
      throw new KoalaDataLevelError(
        "FORBIDDEN",
        "Il livello di questo documento non si può cambiare",
      );
  }
  return koalaDocumentLevel(db, actor, artifactId);
}

function ruleView(row: {
  level: string;
  providers: string[] | null;
  euOnly: boolean;
  updatedAt: Date;
}): KoalaLevelRule {
  return {
    level: koalaDataLevel(row.level),
    providers: row.providers,
    euOnly: row.euOnly,
    updatedAt: row.updatedAt,
  };
}

/** The three rules of the space, in level order, and whether this person may change them. */
export async function koalaLevelRules(db: Raw, actor: Actor) {
  const rows = await db.$queryRaw<
    Array<{ level: string; providers: string[] | null; euOnly: boolean; updatedAt: Date }>
  >`SELECT level, providers, "euOnly", "updatedAt" FROM koala_level_rules
    WHERE "spaceId" = ${actor.spaceId} ORDER BY koala_data_level_rank(level)`;
  const [manager] = await db.$queryRaw<Array<{ ok: boolean }>>`
    SELECT koala_approval_person(${actor.spaceId})
      AND koala_space_manager_user(${actor.spaceId}, ${actor.userId}) AS ok`;
  return { rules: rows.map(ruleView), canChange: Boolean(manager?.ok) };
}

/** Owner and administrators only: the database refuses everyone else. */
export async function koalaUpdateLevelRule(
  db: Raw,
  actor: Actor,
  input: { level: KoalaDataLevel; providers: string[] | null; euOnly: boolean },
): Promise<KoalaLevelRule> {
  const providers = input.providers
    ? [...new Set(input.providers.map((id) => id.trim().toLowerCase()))].sort()
    : null;
  const [row] = await db.$queryRaw<
    Array<{ level: string; providers: string[] | null; euOnly: boolean; updatedAt: Date }>
  >`UPDATE koala_level_rules SET providers = ${providers}::text[], "euOnly" = ${input.euOnly}
    WHERE "spaceId" = ${actor.spaceId} AND level = ${input.level}
    RETURNING level, providers, "euOnly", "updatedAt"`;
  if (!row)
    throw new KoalaDataLevelError(
      "FORBIDDEN",
      "Solo il titolare o un amministratore può cambiare le regole dei livelli",
    );
  return ruleView(row);
}

/** For Koala Gateway: the rule of a level in a space. A space without rules admits all. */
export async function koalaLevelRuleForCall(
  db: Raw,
  spaceId: string,
  level: KoalaDataLevel,
): Promise<KoalaLevelRule> {
  const [row] = await runAsSystem(
    "koala gateway: the rule of a level",
    () =>
      db.$queryRaw<
        Array<{ level: string; providers: string[] | null; euOnly: boolean; updatedAt: Date }>
      >`SELECT level, providers, "euOnly", "updatedAt" FROM koala_level_rules
        WHERE "spaceId" = ${spaceId} AND level = ${level}`,
  );
  return row ? ruleView(row) : { level, providers: null, euOnly: false, updatedAt: new Date(0) };
}

/** The level of a call a run makes: its chat's files, what its tools reached, its delegators. */
export async function koalaRunDataLevel(db: Raw, runId: string): Promise<KoalaDataLevel> {
  const [row] = await runAsSystem(
    "koala gateway: the level of a run's call",
    () =>
      db.$queryRaw<Array<{ level: string | null }>>`SELECT koala_run_data_level(${runId}) AS level`,
  );
  return koalaDataLevel(row?.level);
}

/** The highest level among files (unknown or unlabelled files count as Privato). */
export async function koalaArtifactsDataLevel(
  db: Raw,
  spaceId: string,
  artifactIds: readonly string[],
): Promise<KoalaDataLevel> {
  const ids = [...new Set(artifactIds)];
  if (!ids.length) return koalaMaxDataLevel([]);
  const rows = await runAsSystem(
    "koala level: the files a call sends",
    () => db.$queryRaw<Array<{ level: string }>>`SELECT level FROM koala_artifact_levels
      WHERE "spaceId" = ${spaceId} AND "artifactId" = ANY(${ids}::text[])`,
  );
  // A file without a row is Privato, the default the maximum already starts from.
  return koalaMaxDataLevel(rows.map((row) => koalaDataLevel(row.level)));
}

/**
 * A tool brought this run files or another chat's history: the run, and every later call of its
 * chat, carries their level from now on. Raised only, never lowered.
 */
export async function koalaRaiseRunLevel(
  db: Raw,
  run: { id: string; spaceId: string },
  reached: {
    levels?: readonly KoalaDataLevel[];
    artifactIds?: readonly string[];
    threadIds?: readonly string[];
  },
): Promise<KoalaDataLevel> {
  const threadIds = [...new Set(reached.threadIds ?? [])];
  const fromThreads = threadIds.length
    ? await runAsSystem(
        "koala level: the files of the chats a tool read",
        () => db.$queryRaw<Array<{ level: string }>>`SELECT l.level FROM koala_chats_artifacts ca
          JOIN koala_artifact_levels l ON l."artifactId" = ca."artifactId"
          WHERE l."spaceId" = ${run.spaceId} AND ca."threadId" = ANY(${threadIds}::text[])`,
      )
    : [];
  const level = koalaMaxDataLevel([
    await koalaArtifactsDataLevel(db, run.spaceId, reached.artifactIds ?? []),
    ...(reached.levels ?? []),
    ...fromThreads.map((row) => koalaDataLevel(row.level)),
  ]);
  const [row] = await runAsSystem(
    "koala level: raise the level a run reached",
    () =>
      db.$queryRaw<
        Array<{ level: string | null }>
      >`SELECT koala_run_level_raise(${run.id}, ${level}) AS level`,
  );
  return koalaDataLevel(row?.level);
}

/** The highest level among source versions of a practice (their files' levels). */
export async function koalaSourceVersionsDataLevel(
  db: Raw,
  spaceId: string,
  versionIds: readonly string[],
): Promise<KoalaDataLevel> {
  const ids = [...new Set(versionIds)];
  if (!ids.length) return koalaMaxDataLevel([]);
  const rows = await runAsSystem(
    "koala level: the sources a call sends",
    () => db.$queryRaw<Array<{ level: string }>>`SELECT l.level FROM koala_source_versions v
      JOIN koala_artifact_levels l ON l."artifactId" = v."artifactId" AND l."spaceId" = v."spaceId"
      WHERE v."spaceId" = ${spaceId} AND v.id = ANY(${ids}::text[])`,
  );
  return koalaMaxDataLevel(rows.map((row) => koalaDataLevel(row.level)));
}

/** The highest level among all the sources of a practice: for a call that may send any of them. */
export async function koalaPracticeDataLevel(
  db: Raw,
  spaceId: string,
  practiceId: string,
): Promise<KoalaDataLevel> {
  const rows = await runAsSystem(
    "koala level: the sources of a practice",
    () => db.$queryRaw<Array<{ level: string }>>`SELECT l.level FROM koala_source_versions v
      JOIN koala_artifact_levels l ON l."artifactId" = v."artifactId" AND l."spaceId" = v."spaceId"
      WHERE v."spaceId" = ${spaceId} AND v."practiceId" = ${practiceId}`,
  );
  return koalaMaxDataLevel(rows.map((row) => koalaDataLevel(row.level)));
}
