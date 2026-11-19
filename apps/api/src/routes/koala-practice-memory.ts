import { ORPCError } from "@orpc/server";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { KoalaCitationDto, KoalaSourceDto } from "@rakazo/contracts";
import { KOALA_SOURCE_MAX_BYTES } from "@rakazo/contracts";
import { KoalaSourceTextError, koalaSourceText } from "@rakazo/core";
import type { KoalaCitation, KoalaSourceView } from "@rakazo/db";
import {
  addKoalaSourceVersion,
  koalaSourceFile,
  listKoalaPassages,
  listKoalaSources,
  openKoalaCitation,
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

export function practiceMemoryRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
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
      list: authed.practiceSources.list.handler(async ({ context, input }) => ({
        sources: (await listKoalaSources(deps.prisma, scope(context.actor), input.practiceId)).map(
          sourceDto,
        ),
      })),
      passages: authed.practiceSources.passages.handler(async ({ context, input }) => ({
        passages: (await listKoalaPassages(deps.prisma, scope(context.actor), input.versionId)).map(
          koalaCitationDto,
        ),
      })),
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
  };
}
