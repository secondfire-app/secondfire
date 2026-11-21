import { ORPCError } from "@orpc/server";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type {
  KoalaCitationDto,
  KoalaEpisodeDto,
  KoalaFactDto,
  KoalaSourceDto,
} from "@rakazo/contracts";
import { KOALA_SOURCE_MAX_BYTES } from "@rakazo/contracts";
import { KoalaSourceTextError, koalaSourceText } from "@rakazo/core";
import type {
  KoalaCitation,
  KoalaConflictView,
  KoalaDerivationView,
  KoalaEpisodeView,
  KoalaFactView,
  KoalaSourceView,
} from "@rakazo/db";
import {
  addKoalaSourceVersion,
  confirmKoalaFact,
  correctKoalaFact,
  getKoalaPractice,
  koalaCurrentFacts,
  koalaEpisodeFromAction,
  koalaEpisodeFromReceipt,
  koalaFactsKnownAt,
  koalaSourceFile,
  koalaSourceVersionReadable,
  listKoalaConflicts,
  listKoalaDerivations,
  listKoalaEpisodes,
  listKoalaFacts,
  listKoalaPassages,
  listKoalaSources,
  openKoalaCitation,
  proposeKoalaFact,
  recordKoalaEpisode,
  rejectKoalaFact,
  revokeKoalaMemory,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";
import { koalaPracticeCall } from "./koala-practices.js";

/** Koala fork, memoria fase 2: the memory of a practice as the API serves it. */
export function koalaCitationDto(citation: KoalaCitation): KoalaCitationDto {
  return { ...citation, receivedAt: citation.receivedAt.toISOString() };
}
function sourceDto(source: KoalaSourceView): KoalaSourceDto {
  return {
    ...source,
    createdAt: source.createdAt.toISOString(),
    revokedAt: source.revokedAt?.toISOString() ?? null,
    versions: source.versions.map((version) => ({
      ...version,
      receivedAt: version.receivedAt.toISOString(),
      revokedAt: version.revokedAt?.toISOString() ?? null,
    })),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
export function koalaFactDto(fact: KoalaFactView): KoalaFactDto {
  return {
    ...fact,
    validFrom: iso(fact.validFrom),
    validTo: iso(fact.validTo),
    learnedAt: fact.learnedAt.toISOString(),
    confirmedAt: iso(fact.confirmedAt),
    activatedAt: iso(fact.activatedAt),
    supersededAt: iso(fact.supersededAt),
    citations: fact.citations.map(koalaCitationDto),
  };
}
const conflictDto = (conflict: KoalaConflictView) => ({
  ...conflict,
  openedAt: conflict.openedAt.toISOString(),
  resolvedAt: iso(conflict.resolvedAt),
});
const derivationDto = (derivation: KoalaDerivationView) => ({
  ...derivation,
  createdAt: derivation.createdAt.toISOString(),
});
const date = (value: string | undefined) => (value ? new Date(value) : null);
export function koalaEpisodeDto(episode: KoalaEpisodeView): KoalaEpisodeDto {
  return {
    ...episode,
    occurredAt: episode.occurredAt.toISOString(),
    learnedAt: episode.learnedAt.toISOString(),
    citations: episode.citations.map(koalaCitationDto),
  };
}

function decode(contentBase64: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(contentBase64))
    throw new ORPCError("BAD_REQUEST", { message: "Contenuto del file non valido" });
  const bytes = new Uint8Array(Buffer.from(contentBase64, "base64"));
  if (!bytes.byteLength) throw new ORPCError("BAD_REQUEST", { message: "Il file è vuoto" });
  if (bytes.byteLength > KOALA_SOURCE_MAX_BYTES)
    throw new ORPCError("BAD_REQUEST", { message: "Il file è troppo grande" });
  return bytes;
}

function readText(bytes: Uint8Array, mimeType: string, fileName: string) {
  try {
    const text = koalaSourceText(bytes, mimeType, fileName);
    return text.status === "done"
      ? { extraction: "done" as const, passages: text.passages }
      : { extraction: "unsupported" as const, passages: [] };
  } catch (error) {
    if (!(error instanceof KoalaSourceTextError)) throw error;
    if (error.reason === "too_large")
      throw new ORPCError("BAD_REQUEST", { message: "Il documento è troppo grande da leggere" });
    // An unreadable file is still kept as the source it is, without passages.
    return { extraction: "failed" as const, passages: [] };
  }
}

/** Koala fork, chat di pratica: the same checks for a document shared in the practice chat. */
export const koalaDecodeSourceFile = decode;
export const koalaReadSourceText = readText;
export const koalaSourceDto = sourceDto;

export function practiceMemoryRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  // Koala fork, altro spazio (21/11/2026): a practice or a document version this person does not
  // see (another space's, or a practice they are not in) is «not found», never an empty list.
  // Without a practice the facts are the space's own, which every member reads.
  const seen = async (actor: { spaceId: string; userId: string }, practiceId: string | null) => {
    if (practiceId && !(await getKoalaPractice(deps.prisma, scope(actor), practiceId)))
      throw new ORPCError("NOT_FOUND", { message: "Pratica non trovata" });
  };
  const versionSeen = async (actor: { spaceId: string; userId: string }, versionId: string) => {
    if (!(await koalaSourceVersionReadable(deps.prisma, scope(actor), versionId)))
      throw new ORPCError("NOT_FOUND", { message: "File non trovato" });
  };
  return {
    practiceSources: {
      add: authed.practiceSources.add.handler(async ({ context, input }) => {
        const bytes = decode(input.contentBase64);
        const text = readText(bytes, input.mimeType, input.fileName);
        const person = await deps.prisma.user.findUnique({
          where: { id: context.actor.userId },
          select: { name: true },
        });
        const storage = createAdapterContext(
          context.actor,
          `practice:${input.practiceId}`,
          `koala-source:${input.practiceId}`,
        );
        const stored = await deps.artifacts.put(
          { name: input.fileName, mimeType: input.mimeType, bytes },
          storage,
        );
        try {
          const added = await koalaPracticeCall(() =>
            addKoalaSourceVersion(deps.prisma, scope(context.actor), {
              practiceId: input.practiceId,
              sourceId: input.sourceId,
              title: input.title,
              file: {
                name: input.fileName,
                mimeType: input.mimeType,
                bytes,
                storageKey: stored.id,
              },
              documentDate: input.documentDate ?? null,
              channel: "upload",
              origin: "person",
              broughtByName: person?.name.trim() || "Persona",
              level: input.level,
              ...text,
            }),
          );
          return {
            sourceId: added.sourceId,
            versionId: added.versionId,
            version: added.version,
            extraction: text.extraction,
            passageCount: added.passages.length,
          };
        } catch (error) {
          // Nothing points at the stored bytes yet: remove them, keep the original error.
          await deps.artifacts.remove(stored.id, storage).catch(() => undefined);
          throw error;
        }
      }),
      list: authed.practiceSources.list.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          sources: (
            await listKoalaSources(deps.prisma, scope(context.actor), input.practiceId)
          ).map(sourceDto),
        };
      }),
      passages: authed.practiceSources.passages.handler(async ({ context, input }) => {
        await versionSeen(context.actor, input.versionId);
        return {
          passages: (
            await listKoalaPassages(deps.prisma, scope(context.actor), input.versionId)
          ).map(koalaCitationDto),
        };
      }),
      cite: authed.practiceSources.cite.handler(async ({ context, input }) => {
        const citation = await openKoalaCitation(
          deps.prisma,
          scope(context.actor),
          input.passageId,
        );
        if (!citation) throw new ORPCError("NOT_FOUND", { message: "Passaggio non trovato" });
        return { citation: koalaCitationDto(citation) };
      }),
      file: authed.practiceSources.file.handler(async ({ context, input }) => {
        const file = await koalaSourceFile(deps.prisma, scope(context.actor), input.versionId);
        if (!file) throw new ORPCError("NOT_FOUND", { message: "File non trovato" });
        const bytes = await deps.artifacts.get(
          file.storageKey,
          createAdapterContext(context.actor, "practice", `koala-source-file:${input.versionId}`),
        );
        return {
          fileName: file.fileName,
          mimeType: file.mimeType,
          contentBase64: Buffer.from(bytes).toString("base64"),
        };
      }),
    },
    practiceFacts: {
      list: authed.practiceFacts.list.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          facts: (await listKoalaFacts(deps.prisma, scope(context.actor), input)).map(koalaFactDto),
        };
      }),
      current: authed.practiceFacts.current.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          facts: (await koalaCurrentFacts(deps.prisma, scope(context.actor), input)).map(
            koalaFactDto,
          ),
        };
      }),
      knownAt: authed.practiceFacts.knownAt.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          facts: (
            await koalaFactsKnownAt(deps.prisma, scope(context.actor), {
              practiceId: input.practiceId,
              subject: input.subject,
              knownAt: new Date(input.knownAt),
              validAt: input.validAt ? new Date(input.validAt) : undefined,
            })
          ).map(koalaFactDto),
        };
      }),
      propose: authed.practiceFacts.propose.handler(async ({ context, input }) => {
        const proposed = await koalaPracticeCall(() =>
          proposeKoalaFact(deps.prisma, scope(context.actor), {
            ...input,
            validFrom: date(input.validFrom),
            validTo: date(input.validTo),
            origin: "person",
          }),
        );
        return { fact: koalaFactDto(proposed.fact), conflictId: proposed.conflictId };
      }),
      confirm: authed.practiceFacts.confirm.handler(async ({ context, input }) => ({
        fact: koalaFactDto(
          await koalaPracticeCall(() =>
            confirmKoalaFact(deps.prisma, scope(context.actor), input.factId),
          ),
        ),
      })),
      reject: authed.practiceFacts.reject.handler(async ({ context, input }) => ({
        fact: koalaFactDto(
          await koalaPracticeCall(() =>
            rejectKoalaFact(deps.prisma, scope(context.actor), input.factId),
          ),
        ),
      })),
      correct: authed.practiceFacts.correct.handler(async ({ context, input }) => {
        const corrected = await koalaPracticeCall(() =>
          correctKoalaFact(deps.prisma, scope(context.actor), {
            ...input,
            validFrom: date(input.validFrom),
            validTo: date(input.validTo),
          }),
        );
        return {
          fact: koalaFactDto(corrected.fact),
          resolvedConflictId: corrected.resolvedConflictId,
        };
      }),
      conflicts: authed.practiceFacts.conflicts.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          conflicts: (await listKoalaConflicts(deps.prisma, scope(context.actor), input)).map(
            conflictDto,
          ),
        };
      }),
      derivations: authed.practiceFacts.derivations.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          derivations: (await listKoalaDerivations(deps.prisma, scope(context.actor), input)).map(
            derivationDto,
          ),
        };
      }),
      revoke: authed.practiceFacts.revoke.handler(async ({ context, input }) => ({
        revoked: await koalaPracticeCall(() =>
          revokeKoalaMemory(deps.prisma, scope(context.actor), input),
        ),
      })),
    },
    practiceEpisodes: {
      list: authed.practiceEpisodes.list.handler(async ({ context, input }) => {
        await seen(context.actor, input.practiceId);
        return {
          episodes: (
            await listKoalaEpisodes(deps.prisma, scope(context.actor), input.practiceId)
          ).map(koalaEpisodeDto),
        };
      }),
      record: authed.practiceEpisodes.record.handler(async ({ context, input }) => ({
        episode: koalaEpisodeDto(
          await koalaPracticeCall(() =>
            recordKoalaEpisode(deps.prisma, scope(context.actor), {
              ...input,
              occurredAt: date(input.occurredAt) ?? undefined,
              origin: "person",
            }),
          ),
        ),
      })),
      fromAction: authed.practiceEpisodes.fromAction.handler(async ({ context, input }) => ({
        episodes: (
          await koalaPracticeCall(() =>
            koalaEpisodeFromAction(deps.prisma, scope(context.actor), {
              ...input,
              origin: "person",
            }),
          )
        ).map(koalaEpisodeDto),
      })),
      fromReceipt: authed.practiceEpisodes.fromReceipt.handler(async ({ context, input }) => ({
        episode: koalaEpisodeDto(
          await koalaPracticeCall(() =>
            koalaEpisodeFromReceipt(deps.prisma, scope(context.actor), {
              ...input,
              origin: "person",
            }),
          ),
        ),
      })),
    },
  };
}
