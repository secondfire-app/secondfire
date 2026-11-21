import type { KoalaNewsPublishData } from "@rakazo/contracts";
import { KoalaNewsPublishInputSchema } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  koalaNewsList,
  koalaNewsPublish,
  koalaNewsRemove,
  recordAuditEvent,
  runAsSystem,
} from "@rakazo/db";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the operator's command on the server, the one way
 * besides Johnny's account to write the board.
 *   koala-news.js publish [--dry-run]   one entry, or a list of entries, as JSON on stdin
 *   koala-news.js list                  the board, newest first
 *   koala-news.js remove <key>          take an entry off the board
 */
export const KOALA_NEWS_USAGE =
  "Usage: koala-news.js publish [--dry-run] < entry.json | list | remove <key>\n";

export type KoalaNewsCommandResult = { code: number; out: string[]; err: string[] };

type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;

/** Read the entries of `publish`: one object or a list, each checked against the board's schema. */
export function parseKoalaNewsEntries(
  raw: string,
): { ok: true; entries: KoalaNewsPublishData[] } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The entry is not valid JSON." };
  }
  const items = Array.isArray(value) ? value : [value];
  if (!items.length) return { ok: false, error: "No entry to publish." };
  if (items.length > 50) return { ok: false, error: "At most 50 entries at a time." };
  const entries: KoalaNewsPublishData[] = [];
  for (const [index, item] of items.entries()) {
    const parsed = KoalaNewsPublishInputSchema.safeParse(item);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        error: `Entry ${index + 1}: ${issue?.path.join(".") || "entry"}: ${issue?.message ?? "not valid"}`,
      };
    }
    entries.push(parsed.data);
  }
  const keys = new Set(entries.map((entry) => entry.key));
  if (keys.size !== entries.length) return { ok: false, error: "Two entries share the same key." };
  return { ok: true, entries };
}

export async function runKoalaNewsCommand(
  db: Db,
  args: readonly string[],
  readStdin: () => Promise<string>,
): Promise<KoalaNewsCommandResult> {
  const out: string[] = [];
  const err: string[] = [];
  const [action, ...rest] = args;
  if (
    action === "publish" &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === "--dry-run"))
  ) {
    const parsed = parseKoalaNewsEntries(await readStdin());
    if (!parsed.ok) return { code: 1, out, err: [parsed.error] };
    if (rest[0] === "--dry-run") {
      for (const entry of parsed.entries)
        out.push(`would be published: ${entry.key}: ${entry.title}`);
      return { code: 0, out, err };
    }
    // One transaction: a list goes on the board whole or not at all.
    const written = await runAsSystem("the operator publishes entries of the news board", () =>
      db.$transaction(async (tx) => {
        const results: Array<{ id: string; created: boolean; key: string; title: string }> = [];
        for (const entry of parsed.entries) {
          const result = await koalaNewsPublish(tx, entry, { kind: "operator" });
          results.push({ ...result, key: entry.key, title: entry.title });
        }
        return results;
      }),
    );
    for (const result of written) {
      await recordAuditEvent({
        action: result.created ? "koala.news.published" : "koala.news.updated",
        actor: { type: "system", label: "operator" },
        target: { type: "koala_news", id: result.id },
        metadata: { key: result.key, by: "operator" },
      });
      out.push(
        `${result.created ? "published" : "updated"}: ${result.id} ${result.key}: ${result.title}`,
      );
    }
    return { code: 0, out, err };
  }
  if (action === "list" && rest.length === 0) {
    const { entries } = await runAsSystem("the operator lists the news board", () =>
      koalaNewsList(db, { limit: 200 }),
    );
    for (const entry of entries)
      out.push(`${entry.publishedAt.slice(0, 10)}  ${entry.key}  ${entry.title}`);
    if (!entries.length) out.push("The board is empty.");
    return { code: 0, out, err };
  }
  if (action === "remove" && rest.length === 1 && rest[0]?.trim()) {
    const key = rest[0].trim();
    const removed = await runAsSystem("the operator removes an entry of the news board", () =>
      koalaNewsRemove(db, key),
    );
    if (!removed) return { code: 1, out, err: [`No entry with key ${key}.`] };
    await recordAuditEvent({
      action: "koala.news.removed",
      actor: { type: "system", label: "operator" },
      target: { type: "koala_news" },
      metadata: { key, by: "operator" },
    });
    out.push(`removed: ${key}`);
    return { code: 0, out, err };
  }
  return { code: 2, out, err: [KOALA_NEWS_USAGE.trimEnd()] };
}
