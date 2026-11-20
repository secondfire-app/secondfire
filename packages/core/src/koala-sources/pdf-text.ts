import { unzlibSync } from "fflate";
import { KOALA_SOURCE_LIMITS, KoalaSourceTextError } from "./source-limits.js";

/**
 * Text of a PDF, one string per page, read in process: uncompressed or FlateDecode content
 * streams and the text-showing operators (Tj, TJ, ', "). A scanned page, a font with its own
 * glyph encoding, or a page inside a compressed object stream yields no text; such a source is
 * kept with fewer passages, never guessed. A full PDF library would need the owner's approval.
 */
type PdfObject = { dict: string; stream?: Uint8Array };

const latin1 = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 8192)));
  return out;
};

function objects(bytes: Uint8Array, text: string): Map<number, PdfObject> {
  const found = new Map<number, PdfObject>();
  let inflated = 0;
  for (const match of text.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    const start = match.index! + match[0].length;
    const end = text.indexOf("endobj", start);
    if (end < 0) continue;
    const body = text.slice(start, end);
    const streamAt = body.search(/\bstream\r?\n/);
    if (streamAt < 0) {
      found.set(Number(match[1]), { dict: body });
      continue;
    }
    const dict = body.slice(0, streamAt);
    const dataStart = start + streamAt + body.slice(streamAt).match(/^stream\r?\n/)![0].length;
    const dataEnd = text.lastIndexOf("endstream", end);
    if (dataEnd < dataStart) continue;
    let data = bytes.subarray(dataStart, dataEnd);
    if (/\/Filter\s*(?:\[\s*)?\/FlateDecode\s*\]?/.test(dict)) {
      try {
        data = unzlibSync(data);
      } catch {
        continue;
      }
      inflated += data.byteLength;
      if (
        inflated > KOALA_SOURCE_LIMITS.inflatedBytes ||
        data.byteLength > Math.max(1, dataEnd - dataStart) * KOALA_SOURCE_LIMITS.ratio
      )
        throw new KoalaSourceTextError("too_large");
    } else if (/\/Filter/.test(dict)) continue;
    found.set(Number(match[1]), { dict, stream: data });
  }
  objectStreamMembers(found);
  return found;
}

/**
 * Koala fork, 20/11/2026: objects stored inside a compressed object stream (PDF 1.5 and later,
 * as most office programs write), so their pages are found. An object written directly in the
 * file wins over a copy in a stream.
 */
function objectStreamMembers(found: Map<number, PdfObject>) {
  for (const object of [...found.values()]) {
    if (!object.stream || !/\/Type\s*\/ObjStm\b/.test(object.dict)) continue;
    const count = Number(object.dict.match(/\/N\s+(\d+)/)?.[1] ?? 0);
    const first = Number(object.dict.match(/\/First\s+(\d+)/)?.[1] ?? -1);
    if (!count || first < 0 || first > object.stream.byteLength) continue;
    const numbers = (latin1(object.stream.subarray(0, first)).match(/\d+/g) ?? []).map(Number);
    const entries: Array<[number, number]> = [];
    for (let i = 0; i + 1 < numbers.length && entries.length < count; i += 2)
      entries.push([numbers[i]!, numbers[i + 1]!]);
    entries.forEach(([id, offset], index) => {
      if (found.has(id)) return;
      const end = entries[index + 1]?.[1] ?? object.stream!.byteLength - first;
      found.set(id, { dict: latin1(object.stream!.subarray(first + offset, first + end)) });
    });
  }
}

const refs = (value: string) => [...value.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));

/** The page tree the last trailer's catalog names; an update can leave an older tree behind. */
function catalogPages(all: Map<number, PdfObject>, text: string): number | undefined {
  const roots = [...text.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
  const catalog = all.get(Number(roots.at(-1)?.[1]));
  const pages = catalog?.dict.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  return pages ? Number(pages[1]) : undefined;
}

/** Page objects in reading order, from the page tree when there is one. */
function pageOrder(all: Map<number, PdfObject>, text = ""): number[] {
  const isPages = (dict: string) => /\/Type\s*\/Pages\b/.test(dict);
  const isPage = (dict: string) => /\/Type\s*\/Page\b(?!s)/.test(dict);
  const named = catalogPages(all, text);
  const roots =
    named !== undefined && all.has(named)
      ? [[named, all.get(named)!] as const]
      : [...all].filter(([, o]) => isPages(o.dict) && !/\/Parent\s/.test(o.dict));
  const order: number[] = [];
  const seen = new Set<number>();
  const walk = (id: number, depth: number) => {
    const object = all.get(id);
    if (!object || seen.has(id) || depth > 32) return;
    seen.add(id);
    if (isPage(object.dict)) order.push(id);
    else if (isPages(object.dict)) {
      const kids = object.dict.match(/\/Kids\s*\[([^\]]*)\]/);
      for (const kid of kids ? refs(kids[1]!) : []) walk(kid, depth + 1);
    }
  };
  for (const [id] of roots) walk(id, 0);
  if (order.length) return order;
  return [...all].filter(([, o]) => isPage(o.dict)).map(([id]) => id);
}

function literal(source: string, at: number): [string, number] {
  let depth = 1;
  let out = "";
  let i = at;
  while (i < source.length && depth) {
    const c = source[i]!;
    if (c === "\\") {
      const next = source[i + 1] ?? "";
      const octal = source.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
      if (octal) {
        out += String.fromCharCode(parseInt(octal[0], 8));
        i += 1 + octal[0].length;
        continue;
      }
      const escaped: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
      if (next === "\r" || next === "\n") {
        i += next === "\r" && source[i + 2] === "\n" ? 3 : 2;
        continue;
      }
      out += escaped[next] ?? next;
      i += 2;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (depth) out += c;
    i++;
  }
  return [out, i];
}

function hex(value: string): string {
  const digits = value.replace(/[^0-9a-f]/gi, "");
  let out = "";
  for (let i = 0; i < digits.length; i += 2)
    out += String.fromCharCode(parseInt(digits.slice(i, i + 2).padEnd(2, "0"), 16));
  // Two-byte glyph ids of an embedded font are not text: keep only readable characters.
  return /^[\x20-\x7e\xa0-\xff\n\t]*$/.test(out) ? out : "";
}

/** The text a content stream shows, with a line break where it moves to a new line. */
export function pdfContentText(content: string): string {
  let out = "";
  const operands: Array<string | string[] | number> = [];
  const newline = () => {
    if (!out.endsWith("\n")) out += "\n";
  };
  let i = 0;
  while (i < content.length) {
    const c = content[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "%") {
      while (i < content.length && content[i] !== "\n" && content[i] !== "\r") i++;
      continue;
    }
    if (c === "(") {
      const [value, next] = literal(content, i + 1);
      operands.push(value);
      i = next;
      continue;
    }
    if (c === "<" && content[i + 1] !== "<") {
      const end = content.indexOf(">", i);
      operands.push(hex(content.slice(i + 1, end < 0 ? content.length : end)));
      i = end < 0 ? content.length : end + 1;
      continue;
    }
    if (c === "[") {
      const parts: string[] = [];
      i++;
      while (i < content.length && content[i] !== "]") {
        const d = content[i]!;
        if (d === "(") {
          const [value, next] = literal(content, i + 1);
          parts.push(value);
          i = next;
        } else if (d === "<") {
          const end = content.indexOf(">", i);
          parts.push(hex(content.slice(i + 1, end < 0 ? content.length : end)));
          i = end < 0 ? content.length : end + 1;
        } else {
          const number = content.slice(i).match(/^-?\d*\.?\d+/);
          if (number) {
            // A wide negative kern is the space a word processor left between words.
            if (Number(number[0]) < -200) parts.push(" ");
            i += number[0].length;
          } else i++;
        }
      }
      operands.push(parts);
      i++;
      continue;
    }
    const token = content.slice(i).match(/^(-?\d*\.?\d+|\/[^\s/<>[\]()%]+|<<|>>|[A-Za-z'"*]+)/);
    if (!token) {
      i++;
      continue;
    }
    i += token[0].length;
    const word = token[0];
    if (/^-?\d*\.?\d+$/.test(word)) {
      operands.push(Number(word));
      continue;
    }
    if (word.startsWith("/") || word === "<<" || word === ">>") continue;
    switch (word) {
      case "Tj":
        out += String(operands.at(-1) ?? "");
        break;
      case "'":
      case '"':
        newline();
        out += String(operands.at(-1) ?? "");
        break;
      case "TJ": {
        const parts = operands.at(-1);
        out += Array.isArray(parts) ? parts.join("") : "";
        break;
      }
      case "T*":
      case "ET":
        newline();
        break;
      case "Td":
      case "TD": {
        const ty = operands.at(-1);
        if (typeof ty === "number" && ty !== 0) newline();
        break;
      }
      case "Tm":
        newline();
        break;
    }
    operands.length = 0;
  }
  return out;
}

export function pdfPages(bytes: Uint8Array): string[] {
  const text = latin1(bytes);
  if (!text.startsWith("%PDF-")) throw new KoalaSourceTextError("unreadable");
  const all = objects(bytes, text);
  const pages: string[] = [];
  for (const id of pageOrder(all, text)) {
    const page = all.get(id)!;
    const contents = page.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/);
    const streams = contents ? refs(contents[1]!) : [];
    pages.push(
      streams
        .map((ref) => all.get(ref)?.stream)
        .filter((stream): stream is Uint8Array => Boolean(stream))
        .map((stream) => pdfContentText(latin1(stream)))
        .join("\n"),
    );
  }
  return pages;
}

/**
 * Koala fork, 20/11/2026: the same PDF showing only the given pages (1-based, in that order),
 * so a model reads just the scanned pages it asked for. Nothing is rewritten: an incremental
 * update appends a page tree and a catalog that name only those pages, and every object stays
 * as it was (pages still inherit from their old parents). Undefined for an encrypted PDF or
 * when a page cannot be found.
 */
export function pdfWithPages(bytes: Uint8Array, wanted: readonly number[]): Uint8Array | undefined {
  const text = latin1(bytes);
  if (!text.startsWith("%PDF-") || /\/Encrypt\s/.test(text)) return undefined;
  const order = pageOrder(objects(bytes, text), text);
  const ids = wanted.map((page) => order[page - 1]);
  if (!ids.length || ids.some((id) => id === undefined)) return undefined;
  const previous = [...text.matchAll(/startxref\s+(\d+)/g)].at(-1)?.[1];
  if (previous === undefined) return undefined;
  const size = Math.max(
    0,
    ...[...text.matchAll(/\/Size\s+(\d+)/g)].map((m) => Number(m[1])),
    ...[...text.matchAll(/(\d+)\s+\d+\s+obj\b/g)].map((m) => Number(m[1]) + 1),
  );
  const tree = size;
  const catalog = size + 1;
  const start = bytes.byteLength + 1;
  const treeObject = `${tree} 0 obj\n<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(" ")}] /Count ${ids.length} >>\nendobj\n`;
  const catalogObject = `${catalog} 0 obj\n<< /Type /Catalog /Pages ${tree} 0 R >>\nendobj\n`;
  const xrefAt = start + treeObject.length + catalogObject.length;
  const entry = (offset: number) => `${String(offset).padStart(10, "0")} 00000 n \n`;
  const update = [
    "\n",
    treeObject,
    catalogObject,
    `xref\n${tree} 2\n${entry(start)}${entry(start + treeObject.length)}`,
    `trailer\n<< /Size ${catalog + 1} /Root ${catalog} 0 R /Prev ${previous} >>\n`,
    `startxref\n${xrefAt}\n%%EOF\n`,
  ].join("");
  const out = new Uint8Array(bytes.byteLength + update.length);
  out.set(bytes);
  for (let i = 0; i < update.length; i++) out[bytes.byteLength + i] = update.charCodeAt(i);
  return out;
}
