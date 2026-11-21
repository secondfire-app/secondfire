import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaMemoryRef } from "./koala-memory-facts.js";
import { linkKoalaMemory } from "./koala-memory-facts.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 2 blocco C: what memory is made from other memory (summaries,
 * fingerprints, links, lessons), the links that record it, and revocation along them.
 * Whoever does not see the source of a derivation does not see the derivation.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export const KOALA_DERIVATION_KINDS = ["summary", "fingerprint", "link", "lesson"] as const;
export type KoalaDerivationKind = (typeof KOALA_DERIVATION_KINDS)[number];
export type KoalaDerivationView = {
  id: string;
  practiceId: string | null;
  botId: string | null;
  kind: KoalaDerivationKind;
  content: string;
  createdAt: Date;
  from: KoalaMemoryRef[];
};

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala memory|koala practice|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso", true);
  throw error;
}

/**
 * Stores a derivation with what it comes from. A fingerprint (impronta) is only stored here:
 * computing one is a model call, and that goes through Koala Gateway in the caller.
 */
export function addKoalaDerivation(
  db: Db,
  scope: KoalaPracticeScope,
  input: {
    practiceId: string | null;
    kind: KoalaDerivationKind;
    content: string;
    botId?: string | null;
    citations?: readonly string[];
    from: readonly KoalaMemoryRef[];
  },
): Promise<KoalaDerivationView> {
  if (!KOALA_DERIVATION_KINDS.includes(input.kind))
    throw new KoalaPracticeError("BAD_REQUEST", "Tipo di derivazione non valido");
  if (!input.from.length && !input.citations?.length)
    throw new KoalaPracticeError("BAD_REQUEST", "Una derivazione nasce da qualcosa");
  return db.$transaction(async (tx) => {
    try {
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO koala_memory_derivations
          (id, "spaceId", "practiceId", "botId", "userId", kind, content)
        VALUES (${id}, ${scope.spaceId}, ${input.practiceId}, ${input.botId ?? null}, ${scope.userId},
          ${input.kind}, ${await koalaText(tx, "koala_memory_derivations", id, scope.spaceId).seal("content", input.content)})`;
      await linkKoalaMemory(
        tx,
        scope,
        input.practiceId,
        { kind: "derivation", id },
        {
          citations: input.citations,
          derivesFrom: input.from,
        },
      );
      const [view] = await listKoalaDerivationsIn(tx, scope, input.practiceId, [id]);
      return view!;
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

async function listKoalaDerivationsIn(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string | null,
  ids?: string[],
  kind?: KoalaDerivationKind,
): Promise<KoalaDerivationView[]> {
  const rows = await db.$queryRaw<Array<Omit<KoalaDerivationView, "from"> & { spaceId: string }>>`
    SELECT d.id, d."spaceId", d."practiceId", d."botId", d.kind, d.content, d."createdAt"
    FROM koala_memory_derivations d
    WHERE d."spaceId" = ${scope.spaceId} AND d."practiceId" IS NOT DISTINCT FROM ${practiceId}
      ${ids ? Sql.sql`AND d.id IN (${Sql.join(ids)})` : Sql.empty}
      ${kind ? Sql.sql`AND d.kind = ${kind}` : Sql.empty}
    ORDER BY d."createdAt", d.id LIMIT 1000`;
  if (!rows.length) return [];
  const links = await db.$queryRaw<
    Array<{ childId: string; parentKind: KoalaMemoryRef["kind"]; parentId: string }>
  >`SELECT "childId", "parentKind", "parentId" FROM koala_memory_links
    WHERE "childKind" = 'derivation' AND "childId" IN (${Sql.join(rows.map((row) => row.id))})
    ORDER BY "createdAt", id`;
  return Promise.all(
    rows.map(async ({ spaceId, ...row }) => ({
      ...row,
      content: await koalaText(db, "koala_memory_derivations", row.id, spaceId).open(
        "content",
        row.content,
      ),
      from: links
        .filter((link) => link.childId === row.id)
        .map((link) => ({ kind: link.parentKind, id: link.parentId })),
    })),
  );
}

export function listKoalaDerivations(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string | null; kind?: KoalaDerivationKind },
) {
  return listKoalaDerivationsIn(db, scope, input.practiceId, undefined, input.kind);
}

export type KoalaRevocableKind = "source" | "version" | "fact" | "derivation" | "episode";

/**
 * Revokes a source, a version, a fact, a derivation or an episode, and everything derived from it along
 * the links: passages, facts, summaries, fingerprints, links, lessons and episodes. Rows are
 * marked, not deleted. Only a person managing the practice, in person.
 */
export async function revokeKoalaMemory(
  db: Db,
  // The database function reads the person and company from the session, like every barrier.
  _scope: KoalaPracticeScope,
  input: { kind: KoalaRevocableKind; id: string; reason: string },
): Promise<Array<{ kind: string; id: string }>> {
  const reason = input.reason.replace(/\s+/g, " ").trim().slice(0, 500) || "Revocata";
  try {
    return await db.$transaction(
      (tx) =>
        tx.$queryRaw<Array<{ kind: string; id: string }>>`
        SELECT kind, id FROM koala_memory_revoke(${input.kind}, ${input.id}, ${reason})`,
    );
  } catch (error) {
    return refused(error);
  }
}

/**
 * Koala fork: the point where retention will attach. Lists what is revoked or superseded and
 * since when, read-only. No purge exists: what is kept and for how long is decided by the
 * owner and Jack, and a later phase deletes only what they decide.
 */
export async function koalaMemoryRetentionCandidates(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<Array<{ kind: string; id: string; since: Date }>> {
  return runAsSystem(
    "koala memory: retention candidates, read only",
    () =>
      db.$queryRaw<Array<{ kind: string; id: string; since: Date }>>`
      SELECT 'source' AS kind, id, "revokedAt" AS since FROM koala_sources WHERE "spaceId" = ${spaceId} AND "revokedAt" IS NOT NULL
      UNION ALL SELECT 'version', id, "revokedAt" FROM koala_source_versions WHERE "spaceId" = ${spaceId} AND "revokedAt" IS NOT NULL
      UNION ALL SELECT 'fact', id, COALESCE("revokedAt", "supersededAt", "rejectedAt") FROM koala_memory_facts
        WHERE "spaceId" = ${spaceId} AND status IN ('revoked', 'superseded', 'rejected')
      UNION ALL SELECT 'derivation', id, "revokedAt" FROM koala_memory_derivations WHERE "spaceId" = ${spaceId} AND "revokedAt" IS NOT NULL
      UNION ALL SELECT 'episode', id, "revokedAt" FROM koala_memory_episodes WHERE "spaceId" = ${spaceId} AND "revokedAt" IS NOT NULL
      ORDER BY 3, 1, 2`,
  );
}
