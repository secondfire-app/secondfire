import { createHash } from "node:crypto";
import type { Prisma } from "./client.js";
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
  const origin = await koalaUseOrigin(tx, context, true);
  if (!origin?.chatScoped) return;
  const path = koalaUseMemoryPath(koalaUseMemoryDraftPath(publication), origin);
  await tx.memoryDocument.updateMany({
    where: { spaceId: context.spaceId, scope: "bot", botId: origin.botId, path },
    data: { path: path.replace(/publication-([a-f0-9]{64})\.md$/, "note-$1.md") },
  });
}
