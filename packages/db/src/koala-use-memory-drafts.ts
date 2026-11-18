import { createHash } from "node:crypto";
import type { Prisma } from "./database/client.js";
import type { KoalaUseContext } from "./koala-use-origin.js";
import { koalaUseMemoryPath, koalaUseOrigin } from "./koala-use-origin.js";

export type KoalaUseMemoryPublication = {
  kind: "memory";
  scope: "bot" | "user";
  path: string;
  content: string;
  expectedRevision: number;
};

/** JSONB does not retain object-key order. Hash a canonical projection on every lifecycle path. */
export function koalaUseMemoryDraftPath(value: KoalaUseMemoryPublication) {
  const canonical = {
    kind: value.kind,
    scope: value.scope,
    path: value.path,
    content: value.content,
    expectedRevision: value.expectedRevision,
  };
  return `publication-${createHash("sha256").update(JSON.stringify(canonical)).digest("hex")}.md`;
}

/** A denied publication becomes an ordinary private note, preserving the fact and its origin. */
export async function koalaUseDenyMemoryPublication(
  tx: Prisma.TransactionClient,
  context: KoalaUseContext,
  request: unknown,
) {
  const publication = (request as { koalaPublication?: KoalaUseMemoryPublication } | null)
    ?.koalaPublication;
  if (
    publication?.kind !== "memory" ||
    typeof publication.content !== "string" ||
    typeof publication.path !== "string" ||
    !["bot", "user"].includes(publication.scope) ||
    !Number.isSafeInteger(publication.expectedRevision)
  )
    return;
  // Denial still commits after revocation. Only converting its draft needs a live writer.
  const origin = await koalaUseOrigin(tx, context, "if-readable");
  if (!origin?.chatScoped) return;
  const path = koalaUseMemoryPath(koalaUseMemoryDraftPath(publication), origin);
  const where = { spaceId: context.spaceId, scope: "bot", botId: origin.botId };
  const draft = await tx.memoryDocument.findFirst({
    where: { ...where, path },
    select: { id: true, content: true },
  });
  if (!draft) return;
  const notePath = path.replace(/publication-([a-f0-9]{64})\.md$/, "note-$1.md");
  const note = await tx.memoryDocument.findFirst({
    where: { ...where, path: notePath },
    select: { content: true },
  });
  if (note?.content === draft.content) {
    await tx.memoryDocument.delete({ where: { id: draft.id } });
    return;
  }
  // A repeated denial keeps one copy; an independently edited note must not be overwritten.
  await tx.memoryDocument.update({
    where: { id: draft.id },
    data: { path: note ? `${notePath.slice(0, -3)}-${draft.id}.md` : notePath },
  });
}
