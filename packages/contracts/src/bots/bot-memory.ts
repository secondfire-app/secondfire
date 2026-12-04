import * as z from "zod";
import { Id, MemoryScope } from "../ids.js";
import { KoalaUseOriginLabelSchema } from "../koala-use-ui.js";

/** The heading seeded when a bot is created, before it has learned anything. */
export function initialBotMemory(name: string): string {
  return `# ${name}\n\n`;
}

export function isEmptyBotMemory(doc: Pick<MemoryDocument, "path" | "content">): boolean {
  if (!doc.content.trim()) return true;
  if (doc.path !== MEMORY_INDEX_PATH) return false;
  // Match the seed's complete shape, including its trailing blank line. The bot
  // may have been renamed since creation, so its current name is not a baseline.
  const heading = doc.content.split("\n")[0] ?? "";
  return heading.startsWith("# ") && doc.content === initialBotMemory(heading.slice(2));
}

export const MemoryScopeSchema = z.enum(["isolated", "shared"]);

export const MemoryDocumentSchema = z.object({
  useOrigin: KoalaUseOriginLabelSchema.optional(),
  id: Id,
  scope: MemoryScope,
  botId: Id.nullable(),
  path: z.string(),
  content: z.string(),
  revision: z.number().int(),
  updatedAt: z.string(),
});
export type MemoryDocument = z.infer<typeof MemoryDocumentSchema>;

/** Which of a bot's memory documents reach the prompt, and what did not fit. */
export const MemoryPromptDocumentUseSchema = z.object({
  scope: MemoryScope,
  path: z.string(),
  revision: z.number().int(),
  totalBytes: z.number().int().nonnegative(),
  includedBytes: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type MemoryPromptDocumentUse = z.infer<typeof MemoryPromptDocumentUseSchema>;

export const MemoryPromptBudgetSchema = z.object({
  limitBytes: z.number().int().positive(),
  usedBytes: z.number().int().nonnegative(),
  documents: z.array(MemoryPromptDocumentUseSchema),
  omitted: z.array(MemoryPromptDocumentUseSchema),
  spaceRules: z
    .object({
      limitBytes: z.number().int().positive(),
      totalBytes: z.number().int().nonnegative(),
      includedBytes: z.number().int().nonnegative(),
      truncated: z.boolean(),
    })
    .optional(),
});
export type MemoryPromptBudget = z.infer<typeof MemoryPromptBudgetSchema>;

export function omittedMemoryKilobytes(budget: MemoryPromptBudget): number {
  const bytes =
    budget.omitted.reduce((sum, entry) => sum + entry.totalBytes, 0) +
    budget.documents.reduce((sum, entry) => sum + entry.totalBytes - entry.includedBytes, 0);
  return Math.ceil(bytes / 1024);
}

/** Every bot and Space keeps its MEMORY.md index; other memory documents can be deleted. */
export const MEMORY_INDEX_PATH = "MEMORY.md";
/** Reserved shared instructions, editable only by people in Memory settings. */
export const SPACE_RULES_PATH = "RULES.md";
export const SPACE_RULES_MAX_BYTES = 8 * 1024;
export const SPACE_RULES_WRITE_ERROR =
  "Only space members can edit space rules in Memory settings.";

export function isSpaceRulesPath(path: string): boolean {
  return path.trim().replaceAll("\\", "/").split("/").at(-1) === SPACE_RULES_PATH;
}
export function isSpaceRulesDocument(document: {
  scope: string;
  botId?: string | null;
  path: string;
}): boolean {
  return document.scope === "user" && document.botId == null && document.path === SPACE_RULES_PATH;
}
/**
 * What a bot may write to its memory. People can still write more by hand.
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): 4 KB filled up in one morning
 * of project work and the agent forgot what the owner had decided. 16 KB (about 4,000 tokens in
 * every turn) holds a project's decisions and still fits the 32 KB memory context with the
 * space rules (8 KB); past it the agent merges entries by itself (koala-memory-room.ts).
 */
export const BOT_MEMORY_MAX_BYTES = 16 * 1024;
/**
 * Koala fork: where the oldest entries of a memory go when it grows past its hard cap. Memoria
 * pulita (23/11/2026): the archive never enters an agent's instructions; the agent opens it on
 * request with remember read_only.
 */
export const MEMORY_ARCHIVE_PATH = "MEMORY-archivio.md";
/** True for the archive of any memory: an agent's, a chat's or a common one, by any handle. */
export function isMemoryArchivePath(path: string): boolean {
  return path.trim().replaceAll("\\", "/").split("/").at(-1) === MEMORY_ARCHIVE_PATH;
}
export function isDeletableMemoryDocument(document: {
  scope: string;
  botId?: string | null;
  path: string;
}): boolean {
  return document.path !== MEMORY_INDEX_PATH && !isSpaceRulesDocument(document);
}
