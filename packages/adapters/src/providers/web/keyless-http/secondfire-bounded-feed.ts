const FEED_ROOTS = new Set(["rss", "feed", "RDF"]);

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: "\u00a0",
  quot: '"',
};

/** Named and numeric entities a field can contain. Local so this pass stays one file. */
function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(#(?:x[\da-f]+|\d+)|amp|apos|gt|lt|nbsp|quot);/gi,
    (entity, code: string) => {
      if (!code.startsWith("#")) return HTML_ENTITIES[code.toLowerCase()] ?? entity;
      const hex = code[1]?.toLowerCase() === "x";
      const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      const invalid = point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff);
      return invalid ? "\ufffd" : String.fromCodePoint(point);
    },
  );
}

const FEED_ENTRIES = new Set(["item", "entry"]);
const FEED_FIELD_NAMES = new Set([
  "title",
  "link",
  "description",
  "summary",
  "content",
  "encoded",
  "subtitle",
]);
const HTML_BREAKS = new Set([
  "p",
  "div",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "tr",
  "blockquote",
]);

type FeedTag = {
  closing: boolean;
  local: string;
  selfClosing: boolean;
  href?: string;
  type?: string;
  end: number;
};

type BoundedField = {
  kind: "field";
  name: string;
  html: boolean;
  href?: string;
  chunks: string[];
  nodes: number;
  skip: number;
  children: boolean;
  anchor?: { href: string; from: number };
};

type BoundedEntry = { kind: "entry"; chunks: string[]; nodes: number };

// One forward pass. Nested wrappers only change a counter: copying text once per level is quadratic.
// SECONDFIRE: feed-depth
export function readBoundedFeed(xml: string): { title: string; text: string } | undefined {
  const lines: string[] = [];
  const stack: Array<BoundedField | BoundedEntry> = [];
  let title: string | undefined;
  let atom = false;
  let sawFeed = false;

  const emitField = (field: BoundedField) => {
    const joined = field.chunks.join("");
    let text =
      field.html && !field.children
        ? htmlFieldText(joined)
        : normalizeWhitespace(atom ? joined : decodeHtmlEntities(joined));
    if (!text && field.href && isWebLink(field.href)) text = field.href;
    if (!text) return;
    if (!title && field.name === "title") title = normalizeWhitespace(text);
    lines.push(text);
  };
  const emitEntry = (entry: BoundedEntry) => {
    const loose = normalizeWhitespace(entry.chunks.join(""));
    if (loose) lines.push(loose);
  };
  const closeForEntry = () => {
    const open = stack.at(-1);
    if (open?.kind === "field") {
      stack.pop();
      emitField(open);
    }
    const entry = stack.at(-1);
    if (entry?.kind === "entry") {
      stack.pop();
      emitEntry(entry);
    }
  };
  const pushText = (value: string, cdata = false) => {
    if (!value) return;
    const frame = stack.at(-1);
    if (!frame || (frame.kind === "field" && frame.skip > 0)) return;
    frame.chunks.push(cdata ? value : decodeXmlEntities(value));
  };
  const closeTag = (local: string) => {
    const frame = stack.at(-1);
    if (!frame) return;
    if (frame.kind === "field" && frame.name === local) {
      stack.pop();
      emitField(frame);
      return;
    }
    if (frame.kind === "entry" && FEED_ENTRIES.has(local)) {
      stack.pop();
      emitEntry(frame);
      return;
    }
    if (frame.nodes > 0) {
      frame.nodes -= 1;
      if (frame.kind !== "field") return;
      if ((local === "script" || local === "style") && frame.skip > 0) frame.skip -= 1;
      if ((local === "a" || local === "link") && frame.anchor) {
        const label = frame.chunks.slice(frame.anchor.from).join("").trim();
        if (label && label !== frame.anchor.href) frame.chunks.push(` (${frame.anchor.href})`);
        frame.anchor = undefined;
      }
      return;
    }
    if (frame.kind === "field") {
      stack.pop();
      emitField(frame);
      closeTag(local);
      return;
    }
    if (FEED_ENTRIES.has(local) || FEED_FIELD_NAMES.has(local)) {
      stack.pop();
      emitEntry(frame);
      closeTag(local);
    }
  };

  let index = 0;
  while (index < xml.length) {
    const start = xml.indexOf("<", index);
    if (start === -1) {
      pushText(xml.slice(index));
      break;
    }
    if (start > index) pushText(xml.slice(index, start));
    if (xml.startsWith("<!--", start)) {
      const end = xml.indexOf("-->", start + 4);
      index = end === -1 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", start)) {
      const end = xml.indexOf("]]>", start + 9);
      pushText(xml.slice(start + 9, end === -1 ? xml.length : end), true);
      index = end === -1 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<!", start) || xml.startsWith("<?", start)) {
      const end = xml.indexOf(">", start + 2);
      index = end === -1 ? xml.length : end + 1;
      continue;
    }
    const tag = readFeedTag(xml, start);
    if (!tag) break;
    index = tag.end;
    if (tag.closing) {
      closeTag(tag.local);
      continue;
    }
    if (!sawFeed && FEED_ROOTS.has(tag.local)) {
      sawFeed = true;
      atom = tag.local === "feed";
    }
    const frame = stack.at(-1);
    if (frame?.kind === "field" && frame.skip > 0) {
      if (!tag.selfClosing) frame.nodes += 1;
      continue;
    }
    if (FEED_ENTRIES.has(tag.local)) {
      closeForEntry();
      lines.push("");
      if (!tag.selfClosing) stack.push({ kind: "entry", chunks: [], nodes: 0 });
      continue;
    }
    if (FEED_FIELD_NAMES.has(tag.local) && frame?.kind !== "field") {
      const field: BoundedField = {
        kind: "field",
        name: tag.local,
        html: feedFieldIsHtml(tag.local, tag.type, atom),
        href: tag.href && decodeXmlEntities(tag.href),
        chunks: [],
        nodes: 0,
        skip: 0,
        children: false,
      };
      if (tag.selfClosing) emitField(field);
      else stack.push(field);
      continue;
    }
    if (!frame || tag.selfClosing) continue;
    frame.nodes += 1;
    if (frame.kind !== "field") continue;
    frame.children = true;
    if (tag.local === "script" || tag.local === "style") frame.skip += 1;
    else if (tag.href && isWebLink(tag.href)) {
      frame.anchor = { href: decodeXmlEntities(tag.href), from: frame.chunks.length };
    }
  }
  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) break;
    if (frame.kind === "field") emitField(frame);
    else emitEntry(frame);
  }
  if (!sawFeed) return undefined;
  return { title: title ?? "Untitled", text: normalizeArticleText(lines.join("\n")) };
}

function feedFieldIsHtml(local: string, type: string | undefined, atom: boolean): boolean {
  const kind = type?.trim().toLowerCase();
  if (kind) return kind === "html" || kind === "text/html" || kind === "xhtml";
  return !atom && (local === "description" || local === "encoded");
}

function isWebLink(href: string): boolean {
  const head = href.slice(0, 8).toLowerCase();
  return head.startsWith("https://") || head.startsWith("http://");
}

const XML_ENTITIES: Record<string, string> = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' };

/** XML text is decoded once. CDATA stays literal, then a plain RSS field decodes HTML entities. */
function decodeXmlEntities(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&(#(?:x[\da-f]+|\d+)|amp|apos|gt|lt|quot);/gi, (entity, code: string) => {
    if (!code.startsWith("#")) return XML_ENTITIES[code.toLowerCase()] ?? entity;
    const hex = code[1]?.toLowerCase() === "x";
    const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    const invalid = point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff);
    return invalid ? "\ufffd" : String.fromCodePoint(point);
  });
}

function readFeedTag(xml: string, start: number): FeedTag | undefined {
  let cursor = start + 1;
  let closing = false;
  if (xml.startsWith("/", cursor)) {
    closing = true;
    cursor += 1;
  }
  const nameStart = cursor;
  while (cursor < xml.length && feedNameChar(xml.charCodeAt(cursor), xml[cursor] ?? ""))
    cursor += 1;
  if (cursor === nameStart) return undefined;
  const raw = xml.slice(nameStart, cursor);
  const colon = raw.lastIndexOf(":");
  const local = colon === -1 ? raw : raw.slice(colon + 1);
  let href: string | undefined;
  let type: string | undefined;
  while (cursor < xml.length) {
    const char = xml[cursor] ?? "";
    if (char === " " || char === "\n" || char === "\r" || char === "\t") {
      cursor += 1;
      continue;
    }
    if (char === ">") return { closing, local, selfClosing: false, href, type, end: cursor + 1 };
    if (char === "/" && xml[cursor + 1] === ">") {
      return { closing, local, selfClosing: !closing, href, type, end: cursor + 2 };
    }
    const attrStart = cursor;
    while (cursor < xml.length && feedNameChar(xml.charCodeAt(cursor), xml[cursor] ?? ""))
      cursor += 1;
    if (cursor === attrStart) {
      cursor += 1;
      continue;
    }
    const attrName = xml.slice(attrStart, cursor);
    while (cursor < xml.length && feedSpace(xml[cursor] ?? "")) cursor += 1;
    let value = "";
    if (xml[cursor] === "=") {
      cursor += 1;
      while (cursor < xml.length && feedSpace(xml[cursor] ?? "")) cursor += 1;
      const quote = xml[cursor];
      if (quote === '"' || quote === "'") {
        const valueEnd = xml.indexOf(quote, cursor + 1);
        if (valueEnd === -1) return undefined;
        value = xml.slice(cursor + 1, valueEnd);
        cursor = valueEnd + 1;
      } else {
        const valueStart = cursor;
        while (cursor < xml.length && !feedSpace(xml[cursor] ?? "") && xml[cursor] !== ">")
          cursor += 1;
        value = xml.slice(valueStart, cursor);
      }
    }
    const attrLocal = attrName.slice(attrName.lastIndexOf(":") + 1);
    if (attrLocal === "href") href = value;
    else if (attrLocal === "type") type = value;
  }
  return undefined;
}

function feedNameChar(code: number, char: string): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    char === "_" ||
    char === ":" ||
    char === "-" ||
    char === "."
  );
}

function feedSpace(char: string): boolean {
  return char === " " || char === "\n" || char === "\r" || char === "\t";
}

/** HTML stored in a feed field. Link addresses stay, and script or style text does not. */
function htmlFieldText(html: string): string {
  let text = "";
  let index = 0;
  let skip = 0;
  let anchor: { href: string; at: number } | undefined;
  while (index < html.length) {
    const start = html.indexOf("<", index);
    if (start === -1) {
      if (skip === 0) text += decodeHtmlEntities(html.slice(index));
      break;
    }
    if (skip === 0 && start > index) text += decodeHtmlEntities(html.slice(index, start));
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    const tag = readFeedTag(html, start);
    if (!tag) {
      if (skip === 0) text += "<";
      index = start + 1;
      continue;
    }
    index = tag.end;
    const local = tag.local.toLowerCase();
    if (tag.closing) {
      if ((local === "script" || local === "style") && skip > 0) skip -= 1;
      else if (skip === 0 && local === "a" && anchor) {
        const label = text.slice(anchor.at).trim();
        if (label && label !== anchor.href) text += ` (${anchor.href})`;
        anchor = undefined;
      }
      if (skip === 0 && HTML_BREAKS.has(local)) text += "\n";
      continue;
    }
    if (local === "script" || local === "style") {
      if (!tag.selfClosing) skip += 1;
      continue;
    }
    if (skip > 0) continue;
    if (local === "br" || HTML_BREAKS.has(local)) text += "\n";
    if (local === "a" && tag.href && isWebLink(tag.href)) {
      anchor = { href: decodeXmlEntities(tag.href), at: text.length };
    }
  }
  return normalizeArticleText(text);
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function normalizeArticleText(text: string): string {
  // Collapse runs before trimming line ends: /[ \t]+\n/ rescans long runs quadratically.
  return text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
