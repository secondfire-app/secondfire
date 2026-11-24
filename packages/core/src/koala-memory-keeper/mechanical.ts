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
 * sheet has that name, a missing title, an identical copy.
 *
 * Memoria pulita (23/11/2026, the owner's rule: «se c'è un doppione va eliminato»): an identical
 * copy in the same folder is deleted, and the `[[…]]` links that pointed to it now point to the
 * sheet that stays. The caller keeps the deleted text, so a person can bring the copy back. A copy
 * in another folder belongs to another enclosure and is left alone.
 */
export type KoalaKeeperSheet = { path: string; content: string; updatedAt: string };

export type KoalaKeeperFix =
  | { kind: "link_form"; path: string; from: string; to: string }
  | { kind: "link_moved"; path: string; from: string; to: string }
  | { kind: "title_added"; path: string; title: string }
  /** `copy` is the deleted sheet the link pointed to; `start` is where `to` begins afterwards. */
  | { kind: "link_duplicate"; path: string; from: string; to: string; start: number; copy: string }
  | { kind: "duplicate_deleted"; path: string; original: string };
export type KoalaKeeperFixKind = KoalaKeeperFix["kind"];

export type KoalaKeeperUpdate = { path: string; content: string; fixes: KoalaKeeperFix[] };
/** An identical copy to delete: its text is what a person gets back with «Riporta indietro». */
export type KoalaKeeperDelete = { path: string; original: string; content: string };
export type KoalaKeeperMechanical = {
  updates: KoalaKeeperUpdate[];
  deletes: KoalaKeeperDelete[];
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

function normalized(content: string) {
  return content.replace(/\r\n?/g, "\n").trim();
}

/** The text of a copy without the «Superato il …» line the keeper used to put on top. */
function withoutMark(content: string) {
  const text = normalized(content);
  return SUPERSEDED.test(text.split("\n", 1)[0] ?? "")
    ? text.split("\n").slice(1).join("\n").trim()
    : text;
}

/** The enclosure of a sheet: its top folder; sheets at the root are common to the space. */
export function koalaKeeperEnclosure(path: string) {
  const parts = path.split("/");
  return parts.length > 1 ? parts[0]!.normalize("NFC").toLowerCase() : "";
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

function fixLinks(
  index: Index,
  sheet: KoalaKeeperSheet,
  deleted: ReadonlyMap<string, string>,
  only: "all" | "duplicates",
) {
  const fixes: KoalaKeeperFix[] = [];
  const broken: string[] = [];
  let content = sheet.content;
  // From the end, so earlier offsets stay valid.
  for (const link of memoryWikiLinks(sheet.content).reverse()) {
    const raw = sheet.content.slice(link.start, link.end);
    const found = linkTarget(index, sheet.path, link.target);
    // A link to a copy that is going away follows it to the sheet that stays.
    const stays = found.kind === "none" ? undefined : deleted.get(found.path);
    const target =
      found.kind !== "none" && stays !== undefined
        ? { kind: "link_duplicate" as const, path: stays, copy: found.path }
        : found;
    if (only === "duplicates" && target.kind !== "link_duplicate") continue;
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
    fixes.unshift(
      target.kind === "link_duplicate"
        ? {
            kind: target.kind,
            path: sheet.path,
            from: raw,
            to: wanted,
            start: link.start,
            copy: target.copy,
          }
        : { kind: target.kind, path: sheet.path, from: raw, to: wanted },
    );
  }
  // Earlier rewrites in the same sheet moved the later ones: say where each one is now.
  let shift = 0;
  for (const fix of fixes) {
    if (fix.kind === "link_duplicate") fix.start += shift;
    if ("from" in fix) shift += fix.to.length - fix.from.length;
  }
  return { content, fixes, broken };
}

/**
 * Identical copies inside one enclosure, oldest first: the first stays, the others go. A copy the
 * keeper marked «Superato» before this rule counts by the text under its mark.
 */
function duplicateGroups(sheets: readonly KoalaKeeperSheet[]) {
  const groups = new Map<string, KoalaKeeperSheet[]>();
  for (const sheet of sheets) {
    const text = withoutMark(sheet.content);
    if (!text) continue;
    const key = `${koalaKeeperEnclosure(sheet.path)}\0${text}`;
    groups.set(key, [...(groups.get(key) ?? []), sheet]);
  }
  const originals = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // A sheet already marked as a copy is never the one that stays.
    const marked = (sheet: KoalaKeeperSheet) =>
      Number(SUPERSEDED.test(normalized(sheet.content).split("\n", 1)[0] ?? ""));
    const ordered = [...group].sort(
      (a, b) =>
        marked(a) - marked(b) ||
        a.updatedAt.localeCompare(b.updatedAt) ||
        a.path.localeCompare(b.path),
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

/** Sheets that reach `target` with a Markdown link: the keeper does not rewrite those. */
function markdownLinked(sheets: readonly KoalaKeeperSheet[], existing: ReadonlySet<string>) {
  const linked = new Set<string>();
  for (const sheet of sheets) {
    let content = sheet.content;
    for (const link of memoryWikiLinks(sheet.content).reverse())
      content =
        content.slice(0, link.start) + " ".repeat(link.end - link.start) + content.slice(link.end);
    const { references } = parseMemorySheet(sheet.path, content);
    for (const path of resolveMemoryReferences(sheet.path, references, existing).links)
      if (path !== sheet.path) linked.add(path);
  }
  return linked;
}

/**
 * The mechanical pass over the sheets in focus. Links are checked against every sheet, and an
 * identical copy is found anywhere in its folder, but only sheets in focus are changed or deleted.
 * The one exception keeps links whole: a `[[…]]` link to a deleted copy is moved in every sheet.
 */
export function koalaKeeperMechanical(
  sheets: readonly KoalaKeeperSheet[],
  focus: ReadonlySet<string> | "all",
  /** Copies a person brought back after a cleaning: they are never deleted again. */
  keep: ReadonlySet<string> = new Set(),
): KoalaKeeperMechanical {
  const index = indexPaths(sheets.map((sheet) => sheet.path));
  const copies = duplicateGroups(sheets);
  const byMarkdown = copies.size ? markdownLinked(sheets, index.existing) : new Set<string>();
  // A copy a Markdown link still points to stays: deleting it would break that link.
  const deleted = new Map(
    [...copies].filter(
      ([path]) => (focus === "all" || focus.has(path)) && !byMarkdown.has(path) && !keep.has(path),
    ),
  );
  const updates: KoalaKeeperUpdate[] = [];
  const deletes: KoalaKeeperDelete[] = [];
  const broken: KoalaKeeperMechanical["broken"] = [];
  const after = new Map(sheets.map((sheet) => [sheet.path, sheet] as const));
  for (const sheet of [...sheets].sort((a, b) => a.path.localeCompare(b.path))) {
    const original = deleted.get(sheet.path);
    if (original) {
      deletes.push({ path: sheet.path, original, content: sheet.content });
      after.delete(sheet.path);
      continue;
    }
    const inFocus = focus === "all" || focus.has(sheet.path);
    if (!inFocus && !deleted.size) continue;
    const links = fixLinks(index, sheet, deleted, inFocus ? "all" : "duplicates");
    let content = links.content;
    const fixes = [...links.fixes];
    for (const target of links.broken) broken.push({ path: sheet.path, target });
    if (inFocus && !memorySheetHasTitle(content)) {
      const title = koalaKeeperTitleFromPath(sheet.path);
      content = withTitle(content, title);
      fixes.push({ kind: "title_added", path: sheet.path, title });
    }
    if (fixes.length) {
      updates.push({ path: sheet.path, content, fixes });
      after.set(sheet.path, { ...sheet, content });
    }
  }
  return { updates, deletes, broken, orphans: koalaKeeperOrphans([...after.values()], focus) };
}
