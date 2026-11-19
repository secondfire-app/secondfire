import {
  memorySheetHasTitle,
  memoryWikiLinkCandidates,
  memoryWikiLinks,
  parseMemorySheet,
  resolveMemoryReferences,
} from "../memory-sheet.js";

/**
 * Koala fork, custode della memoria: the fixes it makes on its own. Only what is certain from the
 * sheets themselves: a wiki link in the wrong form, a link to a sheet that moved when exactly one
 * sheet has that name, a missing title, an identical copy. Nothing is ever deleted: a copy is
 * marked superseded, with the date, and keeps its text.
 */
export type KoalaKeeperSheet = { path: string; content: string; updatedAt: string };

export type KoalaKeeperFix =
  | { kind: "link_form"; path: string; from: string; to: string }
  | { kind: "link_moved"; path: string; from: string; to: string }
  | { kind: "title_added"; path: string; title: string }
  | { kind: "duplicate_marked"; path: string; original: string };
export type KoalaKeeperFixKind = KoalaKeeperFix["kind"];

export type KoalaKeeperUpdate = { path: string; content: string; fixes: KoalaKeeperFix[] };
export type KoalaKeeperMechanical = {
  updates: KoalaKeeperUpdate[];
  /** Links to a sheet that does not exist and has no certain new path: counted, left as they are. */
  broken: { path: string; target: string }[];
  /** Sheets nothing links to and that link nowhere: a person decides to link or archive them. */
  orphans: string[];
};

/** Index sheets at the root are entry points, never orphans. */
const ENTRY_POINTS = new Set(["readme.md", "memory.md", "index.md", "indice.md"]);
const SUPERSEDED = /^Superato il \d{4}-\d{2}-\d{2}: doppione identico di /m;
const PROVENANCE = /^(Detto da|Quando):/i;

/** `[[cartella/foglio]]`: the one form, from the memory root, without `.md`. */
export function koalaKeeperLinkPath(path: string) {
  return path.endsWith(".md") ? path.slice(0, -3) : path;
}

export function koalaKeeperTitleFromPath(path: string) {
  const name = koalaKeeperLinkPath(path.split("/").at(-1) ?? path)
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "Foglio";
}

function eol(content: string) {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function withTitle(content: string, title: string) {
  const newline = eol(content);
  const lines = content.split(/\r?\n/);
  let index = 0;
  while (index < lines.length && (!lines[index]!.trim() || PROVENANCE.test(lines[index]!.trim())))
    index++;
  const head = lines.slice(0, index);
  while (head.length && !head.at(-1)!.trim()) head.pop();
  const rest = lines.slice(index);
  return [
    ...head,
    ...(head.length ? [""] : []),
    `# ${title}`,
    ...(rest.length && rest.some((line) => line.trim()) ? ["", ...rest] : [""]),
  ].join(newline);
}

function markDuplicate(content: string, original: string, today: string) {
  const newline = eol(content);
  return `Superato il ${today}: doppione identico di [[${koalaKeeperLinkPath(original)}]].${newline}${newline}${content}`;
}

function normalized(content: string) {
  return content.replace(/\r\n?/g, "\n").trim();
}

type Index = {
  existing: ReadonlySet<string>;
  byLowerPath: Map<string, string[]>;
  byName: Map<string, string[]>;
};
function indexPaths(paths: readonly string[]): Index {
  const byLowerPath = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  for (const path of paths) {
    byLowerPath.set(path.toLowerCase(), [...(byLowerPath.get(path.toLowerCase()) ?? []), path]);
    const name = path.split("/").at(-1)!.toLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), path]);
  }
  return { existing: new Set(paths), byLowerPath, byName };
}

/** Where a wiki link points, and whether the place is certain. */
function linkTarget(index: Index, from: string, target: string) {
  const candidates = memoryWikiLinkCandidates(from, target);
  if (!candidates.length) return { kind: "none" as const };
  const found = candidates.find((path) => index.existing.has(path));
  if (found) return { kind: "link_form" as const, path: found };
  const sameLetters = [
    ...new Set(candidates.flatMap((path) => index.byLowerPath.get(path.toLowerCase()) ?? [])),
  ];
  if (sameLetters.length === 1) return { kind: "link_form" as const, path: sameLetters[0]! };
  const named = index.byName.get(candidates[0]!.split("/").at(-1)!.toLowerCase()) ?? [];
  if (named.length === 1) return { kind: "link_moved" as const, path: named[0]! };
  return { kind: "broken" as const, path: candidates[0]! };
}

function fixLinks(index: Index, sheet: KoalaKeeperSheet) {
  const fixes: KoalaKeeperFix[] = [];
  const broken: string[] = [];
  let content = sheet.content;
  // From the end, so earlier offsets stay valid.
  for (const link of memoryWikiLinks(sheet.content).reverse()) {
    const raw = sheet.content.slice(link.start, link.end);
    const target = linkTarget(index, sheet.path, link.target);
    if (target.kind === "none") continue;
    if (target.kind === "broken") {
      broken.unshift(link.target);
      continue;
    }
    if (target.path === sheet.path) continue;
    const pipe = raw.includes("\\|") ? "\\|" : "|";
    const wanted = `[[${koalaKeeperLinkPath(target.path)}${link.section === null ? "" : `#${link.section}`}${link.label === null ? "" : `${pipe}${link.label}`}]]`;
    if (wanted === raw) continue;
    content = content.slice(0, link.start) + wanted + content.slice(link.end);
    fixes.unshift({ kind: target.kind, path: sheet.path, from: raw, to: wanted });
  }
  return { content, fixes, broken };
}

/** Identical copies, oldest first: the first stays, the others are marked. */
function duplicateGroups(sheets: readonly KoalaKeeperSheet[]) {
  const groups = new Map<string, KoalaKeeperSheet[]>();
  for (const sheet of sheets) {
    const text = normalized(sheet.content);
    if (!text || SUPERSEDED.test(text)) continue;
    groups.set(text, [...(groups.get(text) ?? []), sheet]);
  }
  const originals = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort(
      (a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.path.localeCompare(b.path),
    );
    for (const copy of ordered.slice(1)) originals.set(copy.path, ordered[0]!.path);
  }
  return originals;
}

export function koalaKeeperOrphans(
  sheets: readonly KoalaKeeperSheet[],
  focus: ReadonlySet<string> | "all",
) {
  const existing = new Set(sheets.map((sheet) => sheet.path));
  const linked = new Set<string>();
  for (const sheet of sheets) {
    const { references } = parseMemorySheet(sheet.path, sheet.content);
    const { links } = resolveMemoryReferences(sheet.path, references, existing);
    if (links.length) linked.add(sheet.path);
    for (const link of links) linked.add(link);
  }
  return sheets
    .map((sheet) => sheet.path)
    .filter(
      (path) =>
        (focus === "all" || focus.has(path)) &&
        !linked.has(path) &&
        !ENTRY_POINTS.has(path.toLowerCase()),
    )
    .sort();
}

/**
 * The mechanical pass over the sheets in focus. Links are checked against every sheet, and an
 * identical copy is found anywhere in the memory, but only sheets in focus are changed.
 */
export function koalaKeeperMechanical(
  sheets: readonly KoalaKeeperSheet[],
  focus: ReadonlySet<string> | "all",
  today: string,
): KoalaKeeperMechanical {
  const index = indexPaths(sheets.map((sheet) => sheet.path));
  const copies = duplicateGroups(sheets);
  const updates: KoalaKeeperUpdate[] = [];
  const broken: KoalaKeeperMechanical["broken"] = [];
  const after = new Map(sheets.map((sheet) => [sheet.path, sheet] as const));
  for (const sheet of [...sheets].sort((a, b) => a.path.localeCompare(b.path))) {
    if (focus !== "all" && !focus.has(sheet.path)) continue;
    const links = fixLinks(index, sheet);
    let content = links.content;
    const fixes = [...links.fixes];
    for (const target of links.broken) broken.push({ path: sheet.path, target });
    if (!memorySheetHasTitle(content)) {
      const title = koalaKeeperTitleFromPath(sheet.path);
      content = withTitle(content, title);
      fixes.push({ kind: "title_added", path: sheet.path, title });
    }
    const original = copies.get(sheet.path);
    if (original) {
      content = markDuplicate(content, original, today);
      fixes.push({ kind: "duplicate_marked", path: sheet.path, original });
    }
    if (fixes.length) {
      updates.push({ path: sheet.path, content, fixes });
      after.set(sheet.path, { ...sheet, content });
    }
  }
  return { updates, broken, orphans: koalaKeeperOrphans([...after.values()], focus) };
}
