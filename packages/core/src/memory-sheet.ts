import { parseBotAvatarValue } from "@rakazo/contracts";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { resolvePersonaColorDef } from "./avatars/bot-avatar-colors.js";
import { plainTextFromMarkdown } from "./messages/markdown-plain.js";

const parser = unified().use(remarkParse);

/** File paths are API data, never URLs or host paths. Links are resolved separately. */
export function validMemoryPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 1024 &&
    path.split("/").length <= 8 &&
    !/[\\:]/.test(path) &&
    ![...path].some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    ) &&
    path.endsWith(".md") &&
    path.split("/").every((part) => part.length > 0 && !part.startsWith("."))
  );
}

function joinMemoryPath(folder: readonly string[], link: string): string | null {
  if (!link || link.startsWith("/") || /[\\:]/.test(link)) return null;
  const parts = [...folder];
  for (const part of link.split("/")) {
    if (part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  const path = parts.join("/");
  return validMemoryPath(path) ? path : null;
}

export function resolveMemoryLink(from: string, href: string): string | null {
  let link: string;
  try {
    link = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "");
  } catch {
    return null;
  }
  return joinMemoryPath(from.split("/").slice(0, -1), link);
}

const WIKI_LINK = /\[\[([^[\]\n]+)\]\]/g;
/** `[[foto.png]]`, `[[contratto.pdf]]`: an attachment, not a sheet. `[[nota-1.2]]` stays a sheet. */
const ATTACHMENT = /\.[a-z][a-z0-9]{0,4}$/i;

/**
 * Candidate paths for `[[path]]`, `[[path|label]]` or `[[path#section]]`, best first: from the
 * memory root, then from the sheet's folder. `.md` is optional.
 */
export function memoryWikiLinkCandidates(from: string, inner: string): string[] {
  const target = (inner.split("|", 1)[0] ?? "").split("#", 1)[0]!.trim();
  if (!target) return [];
  const file = target.endsWith(".md")
    ? target
    : ATTACHMENT.test(target.split("/").at(-1)!)
      ? null
      : `${target}.md`;
  if (!file) return [];
  const candidates = [
    joinMemoryPath([], file),
    joinMemoryPath(from.split("/").slice(0, -1), file),
  ].filter((path): path is string => path !== null);
  return [...new Set(candidates)];
}

/** One outgoing reference: its candidate paths, best first. */
export type MemoryReference = readonly string[];

/**
 * Picks each reference's first existing sheet. A reference to a missing sheet stays out of the
 * links and is reported as broken. Without `existing`, every reference takes its first candidate.
 */
export function resolveMemoryReferences(
  from: string,
  references: readonly MemoryReference[],
  existing?: ReadonlySet<string>,
): { links: string[]; broken: string[] } {
  const links = new Set<string>();
  const broken = new Set<string>();
  for (const candidates of references) {
    const found = existing ? candidates.find((path) => existing.has(path)) : candidates[0];
    if (found === from) continue;
    if (found) links.add(found);
    else if (candidates[0] && !candidates.includes(from)) broken.add(candidates[0]);
  }
  return { links: [...links], broken: [...broken] };
}

export function memoryFolderColor(
  folder: string,
  agents: readonly { name: string; color: string }[],
): string {
  const color = agents.find((agent) => agent.name.toLowerCase() === folder.toLowerCase())?.color;
  const parsed = color ? parseBotAvatarValue(color) : null;
  return parsed && "color" in parsed && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(parsed.color)
    ? resolvePersonaColorDef(folder, parsed.color).hex
    : "#8A8A8A";
}

/**
 * CommonMark parsing keeps code, images and raw HTML out of the graph's links. Agents also write
 * wiki links (`[[cartella/foglio]]`): they are read from plain text only, never from code.
 */
export function parseMemorySheet(path: string, content: string) {
  const normalized = content.replace(/\r\n?/g, "\n");
  const tree = parser.parse(normalized);
  const definitions = new Map(
    tree.children.flatMap((node) =>
      node.type === "definition" ? [[node.identifier, node.url] as const] : [],
    ),
  );
  const references: MemoryReference[] = [];
  function visit(node: typeof tree | (typeof tree.children)[number]) {
    const href =
      node.type === "link"
        ? node.url
        : node.type === "linkReference"
          ? definitions.get(node.identifier)
          : undefined;
    const target = href ? resolveMemoryLink(path, href) : null;
    if (target) references.push([target]);
    if (node.type === "text")
      for (const match of node.value.matchAll(WIKI_LINK)) {
        const candidates = memoryWikiLinkCandidates(path, match[1]!);
        if (candidates.length) references.push(candidates);
      }
    if ("children" in node) for (const child of node.children) visit(child);
  }
  visit(tree);
  let title = path.split("/").at(-1)!.slice(0, -3);
  let description = "";
  let saidBy: string | null = null;
  let saidAt: string | null = null;
  const lines = normalized.split("\n");
  let index = 0;
  let hasTitle = false;
  while (index < lines.length) {
    const line = lines[index]!.trim();
    if (!line) {
      index++;
      continue;
    }
    const said = /^(Detto da|Quando):\s*(.*)$/i.exec(line);
    if (said) {
      if (said[1]!.toLowerCase() === "detto da") saidBy ??= said[2]!.trim() || null;
      else saidAt ??= said[2]!.trim() || null;
      index++;
      continue;
    }
    if (!hasTitle && /^#\s+/.test(line)) {
      title = plainTextFromMarkdown(line);
      hasTitle = true;
      index++;
      continue;
    }
    if (description || /^(#{1,6}\s|[-*>`~]|\d+\.)/.test(line)) break;
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index]!.trim() &&
      !/^(Detto da|Quando):|^\s*#/.test(lines[index]!)
    )
      paragraph.push(lines[index++]!);
    if (!paragraph.length) break;
    description = plainTextFromMarkdown(paragraph.join(" "), { maxSource: 4096 });
  }
  return {
    path,
    folder: path.includes("/") ? path.split("/")[0]! : "",
    title,
    description,
    saidBy,
    saidAt,
    references,
    links: resolveMemoryReferences(path, references).links,
    body: lines.slice(index).join("\n").trim(),
  };
}
