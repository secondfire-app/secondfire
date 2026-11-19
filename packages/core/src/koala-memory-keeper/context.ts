import { koalaKeywordScores } from "../koala-search/keyword.js";
import { parseMemorySheet, resolveMemoryReferences } from "../memory-sheet.js";
import type { KoalaKeeperSheet } from "./mechanical.js";

/**
 * Koala fork, custode della memoria: what the keeper reads around one sheet before asking the
 * model. The sheets linked in both directions, the sheets on the same subject (the word search of
 * memoria fase 3, by names and terms) and a short index of the whole space memory.
 */
export const KOALA_KEEPER_LINKED_MAX = 6;
export const KOALA_KEEPER_TOPIC_MAX = 3;
export const KOALA_KEEPER_INDEX_MAX_CHARS = 6_000;
export const KOALA_KEEPER_SHEET_MAX_CHARS = 6_000;

export type KoalaKeeperContext = {
  focus: KoalaKeeperSheet;
  linked: KoalaKeeperSheet[];
  topic: KoalaKeeperSheet[];
  index: string;
};

type Parsed = ReturnType<typeof parseMemorySheet>;

export class KoalaKeeperLibrary {
  private readonly parsed = new Map<string, Parsed>();
  private readonly outgoing = new Map<string, string[]>();
  private readonly byPath: Map<string, KoalaKeeperSheet>;
  constructor(readonly sheets: readonly KoalaKeeperSheet[]) {
    this.byPath = new Map(sheets.map((sheet) => [sheet.path, sheet] as const));
    const existing = new Set(this.byPath.keys());
    for (const sheet of sheets) {
      const parsed = parseMemorySheet(sheet.path, sheet.content);
      this.parsed.set(sheet.path, parsed);
      this.outgoing.set(
        sheet.path,
        resolveMemoryReferences(sheet.path, parsed.references, existing).links,
      );
    }
  }

  sheet(path: string) {
    return this.byPath.get(path);
  }

  /** Linked both ways, nearest first: what the sheet points to, then what points to it. */
  linked(path: string) {
    const out = this.outgoing.get(path) ?? [];
    const incoming = [...this.outgoing.entries()]
      .filter(([from, links]) => from !== path && links.includes(path))
      .map(([from]) => from)
      .sort();
    return [...new Set([...out, ...incoming])]
      .slice(0, KOALA_KEEPER_LINKED_MAX)
      .map((linked) => this.byPath.get(linked)!);
  }

  /** Same subject by words: the title, the description and the headings ask the others. */
  topic(path: string, exclude: ReadonlySet<string>) {
    const parsed = this.parsed.get(path);
    if (!parsed) return [];
    const headings = parsed.body
      .split("\n")
      .filter((line) => /^#{1,6}\s/.test(line))
      .join(" ");
    const query = `${parsed.title} ${parsed.description} ${headings} ${parsed.folder}`;
    const others = this.sheets.filter((sheet) => sheet.path !== path && !exclude.has(sheet.path));
    return koalaKeywordScores(
      query,
      others.map((sheet) => {
        const other = this.parsed.get(sheet.path)!;
        return {
          id: sheet.path,
          text: `${other.title} ${other.title} ${other.description} ${sheet.content.slice(0, 4_000)}`,
        };
      }),
    )
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, KOALA_KEEPER_TOPIC_MAX)
      .map((scored) => this.byPath.get(scored.id)!);
  }

  /** One line per sheet: path, title and description, cut to a fixed size. */
  index() {
    let text = "";
    for (const sheet of [...this.sheets].sort((a, b) => a.path.localeCompare(b.path))) {
      const parsed = this.parsed.get(sheet.path)!;
      const line = `- ${sheet.path}: ${parsed.title}${parsed.description ? ` — ${parsed.description.slice(0, 160)}` : ""}\n`;
      if (text.length + line.length > KOALA_KEEPER_INDEX_MAX_CHARS) {
        text += `- … altri fogli non elencati\n`;
        break;
      }
      text += line;
    }
    return text;
  }

  context(path: string): KoalaKeeperContext | undefined {
    const focus = this.byPath.get(path);
    if (!focus) return undefined;
    const linked = this.linked(path);
    const topic = this.topic(path, new Set(linked.map((sheet) => sheet.path)));
    return { focus, linked, topic, index: this.index() };
  }

  /** The best sheet to suggest linking an orphan to, if any shares its words. */
  suggestion(path: string) {
    return this.topic(path, new Set())[0];
  }
}
