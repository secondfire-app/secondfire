import { isDeepStrictEqual } from "node:util";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { isRecord } from "@rakazo/core";

/**
 * Chunk and total-size limits calibrated against Model Armor's 65,536-token unary cutoff and
 * Secondfire's 1 MB MCP payload ceiling (`MAX_RESULT_BYTES = 1_000_000`):
 * - 40,000 chars (capped at 48,000 UTF-8 bytes per chunk) stays mathematically <= 48,000 tokens
 *   even under worst-case 1-token-per-byte fallback.
 * - 2,000-char overlap (step 38,000) covers prompts straddling chunk boundaries.
 * - 1,000,000-char total cap (~27 chunks <= 28) accommodates multi-newsletter threads (e.g. 3-5
 *   newsletters of ~90k HTML + ~30k plain text) after deduplication and binary Base64 stripping.
 * - 64 total calls covers whole check + binary-search isolation on 50+ results + final combined
 *   re-screen while staying well below Google's 1,200 requests/minute project limit.
 */
export const DEFAULT_CHUNK_CHARS = 40_000;
const DEFAULT_CHUNK_MAX_UTF8_BYTES = 48_000;
export const DEFAULT_OVERLAP_CHARS = 2_000;
export const DEFAULT_MAX_TOTAL_CHARS = 1_000_000;
export const DEFAULT_MAX_CHUNKS = 28;
export const DEFAULT_MAX_CONCURRENCY = 4;
export const DEFAULT_MAX_TOTAL_CALLS = 64;
const MAX_WALK_DEPTH = 32;
const MAX_DECODE_PASSES = 6;
const BINARY_OMITTED_MARKER = "[binary data omitted]";

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  tab: "\t",
  newline: "\n",
  colon: ":",
  semi: ";",
  lpar: "(",
  rpar: ")",
  lsqb: "[",
  rsqb: "]",
  lcub: "{",
  rcub: "}",
  sol: "/",
  bsol: "\\",
  num: "#",
  percnt: "%",
  commat: "@",
  excl: "!",
  quest: "?",
  period: ".",
  comma: ",",
  ast: "*",
  plus: "+",
  equals: "=",
  lowbar: "_",
  hyphen: "-",
  dash: "-",
  ndash: "-",
  mdash: "-",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

const INVISIBLE_AND_VS_CHARS =
  /(?:\u00AD|\u180B|\u180C|\u180D|\u180E|\u180F|[\u200B-\u200F]|[\u202A-\u202E]|[\u2060-\u206F]|[\uFE00-\uFE0F]|\uFEFF|[\u{E0100}-\u{E01EF}])/gu;
const UNICODE_TAG_RANGE = /[\u{E0020}-\u{E007E}]/gu;
const HTML_COMMENT = /<!--([\s\S]*?)-->/g;
const HTML_OPEN_TAG = /<[a-zA-Z][^>]*>/g;
const HTML_BLOCK_TAG =
  /<\/?(?:p|div|br|li|ul|ol|tr|td|th|table|thead|tbody|tfoot|h[1-6]|section|article|header|footer|nav|aside|main|blockquote|pre|hr|address|dt|dd|figure|figcaption|title|style|script|template|noscript)(?:\s[^>]*)?>/gi;
const HTML_ANY_TAG = /<\/?[a-zA-Z][^>]*>/g;
const HTML_TAG_ATTR_VALUE =
  /\b(?:alt|title|content|aria-label|placeholder|href|srcdoc|value|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const HTML_ENTITY = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,12}));?/g;
const PERCENT_SEQ = /(?:%[0-9A-Fa-f]{2})+/g;
const DATA_BASE64 = /data:[^;,\s]*;base64,([A-Za-z0-9+/_=\r\n \t-]{12,})/gi;
const DATA_BASE64_BINARY = /data:[^;,\s]*;base64,([A-Za-z0-9+/_-]{32,}={0,2})/gi;
const MULTILINE_BASE64 = /(?:^|[\s:])([A-Za-z0-9+/_-]{16,}(?:\r?\n[ \t]*[A-Za-z0-9+/_-]+={0,2})+)/g;
const MIME_BINARY_BASE64 =
  /(?:^|(?<=\n))([A-Za-z0-9+/_-]{60,76}(?:\r?\n[A-Za-z0-9+/_-]{60,76})*(?:\r?\n[A-Za-z0-9+/_-]+={0,2})?)(?=\r?\n|$)/g;
const INLINE_BINARY_BASE64 =
  /(?<![A-Za-z0-9+/_.:/?&=-])([A-Za-z0-9+/_-]{256,}={0,2})(?![A-Za-z0-9+/_=-])/g;
const BASE64_TOKEN = /(?:^|[^A-Za-z0-9+/_-])([A-Za-z0-9+/_-]{16,}={0,2})(?=$|[^A-Za-z0-9+/_=-])/g;
const SPACED_BASE64_RUN =
  /(?:^|[\s:])([A-Za-z0-9+/_-]{2,}(?:[ \t\r\n]+[A-Za-z0-9+/_-]+)+={0,2})(?=$|[\s.,;:!?)\]}"'])/g;

const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

export function isPlainTextBlock(block: unknown): block is { type: "text"; text: string } {
  return isRecord(block) && block.type === "text" && typeof block.text === "string";
}

function isReadableDecodedText(decoded: string): boolean {
  if (decoded.length === 0) return false;
  let printable = 0;
  let alnum = 0;
  for (const char of decoded) {
    const code = char.codePointAt(0)!;
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      printable += 1;
      if (/[\p{L}\p{N}]/u.test(char)) alnum += 1;
    }
  }
  return printable / decoded.length >= 0.85 && alnum >= 4;
}

function tryDecodeBase64Token(raw: string): string | undefined {
  const compact = raw.replace(/\s+/g, "");
  if (compact.length < 16 || compact.length % 4 === 1) return undefined;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return undefined;
  const standard = compact.replace(/-/g, "+").replace(/_/g, "/");
  const padded =
    standard.length % 4 === 0 ? standard : standard + "=".repeat(4 - (standard.length % 4));
  const bytes = Buffer.from(padded, "base64");
  if (bytes.length < 6) return undefined;
  let decoded: string;
  try {
    decoded = utf8FatalDecoder.decode(bytes);
  } catch {
    return undefined;
  }
  return isReadableDecodedText(decoded) ? decoded : undefined;
}

function isUnreadableBinaryBase64(candidate: string, minCompactLength: number): boolean {
  const compact = candidate.replace(/\s+/g, "");
  if (compact.length < minCompactLength || compact.length % 4 === 1) return false;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return false;
  // Readable text (including multi-layer Base64 of text) must stay intact for screening.
  return tryDecodeBase64Token(compact) === undefined;
}

function isStandaloneBinaryBase64(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 128) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) {
    return isUnreadableBinaryBase64(trimmed, 128);
  }
  if (trimmed.includes("\n")) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length >= 2) {
      const prefixValid = lines
        .slice(0, -1)
        .every((line) => line.length >= 60 && line.length <= 76 && /^[A-Za-z0-9+/_-]+$/.test(line));
      const last = lines[lines.length - 1]!;
      const lastValid = last.length <= 76 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(last);
      if (prefixValid && lastValid) {
        return isUnreadableBinaryBase64(lines.join(""), 128);
      }
    }
  }
  return false;
}

function stripBinaryBase64FromString(
  text: string,
  allowStandalone: boolean,
): { text: string; stripped: boolean } {
  if (allowStandalone && isStandaloneBinaryBase64(text)) {
    return { text: BINARY_OMITTED_MARKER, stripped: true };
  }

  let stripped = false;
  let current = text;

  if (current.includes(";base64,")) {
    current = current.replace(DATA_BASE64_BINARY, (match, payload: string) => {
      if (!isUnreadableBinaryBase64(payload, 32)) return match;
      stripped = true;
      return BINARY_OMITTED_MARKER;
    });
  }

  if (current.includes("\n") && current.length >= 128) {
    current = current.replace(MIME_BINARY_BASE64, (match, block: string) => {
      if (!isUnreadableBinaryBase64(block, 128)) return match;
      stripped = true;
      return BINARY_OMITTED_MARKER;
    });
  }

  if (current.length >= 256) {
    current = current.replace(INLINE_BINARY_BASE64, (match, token: string, offset: number) => {
      const before = current.slice(Math.max(0, offset - 512), offset);
      const lastSpace = Math.max(
        before.lastIndexOf(" "),
        before.lastIndexOf("\n"),
        before.lastIndexOf("\t"),
        before.lastIndexOf('"'),
        before.lastIndexOf("'"),
      );
      const wordPrefix = before.slice(lastSpace + 1);
      if (/^https?:\/\//i.test(wordPrefix)) return match;
      if (!isUnreadableBinaryBase64(token, 256)) return match;
      stripped = true;
      return BINARY_OMITTED_MARKER;
    });
  }

  return { text: current, stripped };
}

export function stripBinaryBase64Deep(
  value: unknown,
  state: { stripped: boolean; visited: WeakMap<object, unknown> },
  depth = 0,
): unknown {
  if (depth > MAX_WALK_DEPTH) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object") {
          const innerState = { stripped: false, visited: new WeakMap<object, unknown>() };
          const cleaned = stripBinaryBase64Deep(parsed, innerState, depth + 1);
          if (innerState.stripped) {
            state.stripped = true;
            return JSON.stringify(cleaned);
          }
          return value;
        }
      } catch {
        // Not JSON; handle as plain string below.
      }
    }
    const cleaned = stripBinaryBase64FromString(value, true);
    if (cleaned.stripped) state.stripped = true;
    return cleaned.text;
  }
  if (typeof value !== "object" || value === null) return value;
  const cached = state.visited.get(value);
  if (cached !== undefined) return cached;

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    state.visited.set(value, out);
    let anyChanged = false;
    for (const item of value) {
      const cleaned = stripBinaryBase64Deep(item, state, depth + 1);
      if (cleaned !== item) anyChanged = true;
      out.push(cleaned);
    }
    return anyChanged ? out : value;
  }

  const record = value as Record<string, unknown>;
  const isMediaRecord =
    (record.type === "image" || record.type === "audio") && typeof record.data === "string";
  const out: Record<string, unknown> = {};
  state.visited.set(value, out);
  let anyChanged = false;
  for (const [key, child] of Object.entries(record)) {
    if (
      (isMediaRecord && key === "data") ||
      (key === "blob" && typeof child === "string" && child.trim().length > 0)
    ) {
      state.stripped = true;
      anyChanged = true;
      out[key] = BINARY_OMITTED_MARKER;
      continue;
    }
    const cleaned = stripBinaryBase64Deep(child, state, depth + 1);
    if (cleaned !== child) anyChanged = true;
    out[key] = cleaned;
  }
  return anyChanged ? out : value;
}

export function sanitizeGmailResultForScreening(result: CallToolResult): {
  result: CallToolResult;
  strippedNonText: boolean;
} {
  const rawContent = Array.isArray(result.content) ? result.content : [];
  let strippedNonText = false;
  const nextContent: CallToolResult["content"] = [];

  for (const block of rawContent) {
    if (!isPlainTextBlock(block)) {
      strippedNonText = true;
      continue;
    }
    const trimmed = block.text.trim();
    let cleanedText = block.text;
    let parsedJsonHandled = false;
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object") {
          const innerState = { stripped: false, visited: new WeakMap<object, unknown>() };
          const cleaned = stripBinaryBase64Deep(parsed, innerState);
          if (innerState.stripped) {
            strippedNonText = true;
            cleanedText = JSON.stringify(cleaned);
          }
          parsedJsonHandled = true;
        }
      } catch {
        // Not valid JSON; sanitize as plain text below.
      }
    }
    if (!parsedJsonHandled) {
      const cleaned = stripBinaryBase64FromString(block.text, true);
      if (cleaned.stripped) {
        strippedNonText = true;
        cleanedText = cleaned.text;
      }
    }
    nextContent.push({ type: "text", text: cleanedText });
  }

  let nextStructured = result.structuredContent;
  if (nextStructured !== undefined) {
    const structState = { stripped: false, visited: new WeakMap<object, unknown>() };
    const cleaned = stripBinaryBase64Deep(nextStructured, structState);
    if (structState.stripped) {
      strippedNonText = true;
      nextStructured = cleaned as Record<string, unknown>;
    }
  }

  let nextMeta = result._meta;
  if (nextMeta !== undefined) {
    const metaState = { stripped: false, visited: new WeakMap<object, unknown>() };
    const cleaned = stripBinaryBase64Deep(nextMeta, metaState);
    if (metaState.stripped) {
      strippedNonText = true;
      nextMeta = cleaned as Record<string, unknown>;
    }
  }

  if (!strippedNonText) return { result, strippedNonText: false };
  return {
    strippedNonText: true,
    result: {
      ...result,
      content: nextContent,
      ...(nextStructured !== undefined ? { structuredContent: nextStructured } : {}),
      ...(nextMeta !== undefined ? { _meta: nextMeta } : {}),
    },
  };
}

function normalizeText(text: string): string {
  const untagged = text.replace(UNICODE_TAG_RANGE, (char) =>
    String.fromCodePoint(char.codePointAt(0)! - 0xe0000),
  );
  return untagged.replace(INVISIBLE_AND_VS_CHARS, "").normalize("NFKC");
}

function decodeVariationSelectors(text: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let bytes: number[] = [];

  const flush = () => {
    if (bytes.length < 4) {
      bytes = [];
      return;
    }
    try {
      const decoded = utf8FatalDecoder.decode(Uint8Array.from(bytes));
      const trimmed = decoded.trim();
      if (trimmed.length >= 4 && isReadableDecodedText(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        results.push(trimmed);
      }
    } catch {
      // Not valid UTF-8 variation-selector smuggling.
    }
    bytes = [];
  };

  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (cp >= 0xfe00 && cp <= 0xfe0f) {
      bytes.push(cp - 0xfe00);
    } else if (cp >= 0xe0100 && cp <= 0xe01ef) {
      bytes.push(cp - 0xe0100 + 0x10);
    } else if (bytes.length > 0) {
      flush();
    }
  }
  if (bytes.length > 0) flush();
  return results;
}

function decodeHtmlEntitiesOnce(text: string): string {
  return text.replace(HTML_ENTITY, (match, hex?: string, dec?: string, named?: string) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      if (code >= 0x09 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (dec) {
      const code = Number.parseInt(dec, 10);
      if (code >= 0x09 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (named) {
      const mapped = NAMED_HTML_ENTITIES[named.toLowerCase()];
      if (mapped !== undefined) return mapped;
    }
    return match;
  });
}

function extractHtmlText(text: string): string | undefined {
  if (!/[<&]/.test(text)) return undefined;
  const hasMarkup = /<\/?[a-zA-Z]|<!--/.test(text);
  const hasEntity = HTML_ENTITY.test(text);
  HTML_ENTITY.lastIndex = 0;
  if (!hasMarkup && !hasEntity) return undefined;

  const extras: string[] = [];
  const seenExtras = new Set<string>();
  const pushExtra = (raw: string) => {
    const cleaned = decodeHtmlEntitiesOnce(raw).trim();
    if (cleaned.length < 4 || seenExtras.has(cleaned)) return;
    seenExtras.add(cleaned);
    extras.push(cleaned);
  };

  if (hasMarkup) {
    for (const match of text.matchAll(HTML_COMMENT)) {
      if (match[1]) pushExtra(match[1]);
    }
    for (const tagMatch of text.matchAll(HTML_OPEN_TAG)) {
      for (const attrMatch of tagMatch[0].matchAll(HTML_TAG_ATTR_VALUE)) {
        const value = attrMatch[1] ?? attrMatch[2] ?? attrMatch[3] ?? "";
        if (value) pushExtra(value);
      }
    }
  }

  let plain = text
    .replace(HTML_COMMENT, (_match, inner: string) => `\n${inner}\n`)
    .replace(HTML_BLOCK_TAG, "\n")
    .replace(HTML_ANY_TAG, "");
  plain = decodeHtmlEntitiesOnce(plain);

  const uniqueExtras = extras.filter((item) => !plain.includes(item));
  const combined = uniqueExtras.length > 0 ? `${plain}\n${uniqueExtras.join("\n")}` : plain;
  const normalized = combined
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized || normalized === text.trim()) return undefined;
  return normalized;
}

function decodeUrlTextOnce(text: string): string | undefined {
  if (!/%[0-9A-Fa-f]{2}/.test(text)) return undefined;
  const decoded = text.replace(PERCENT_SEQ, (segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment.replace(/%[0-9A-Fa-f]{2}/g, (byte) => {
        try {
          return decodeURIComponent(byte);
        } catch {
          return byte;
        }
      });
    }
  });
  return decoded !== text ? decoded : undefined;
}

function decodeQuotedPrintableOnce(text: string): string | undefined {
  if (!text.includes("=")) return undefined;
  let working = text;
  let changed = false;

  working = working.replace(/(^|[^\r\n])=[ \t]*\r?\n/g, (match, before: string, offset: number) => {
    if (before === "=") return match;
    const lineStart = working.lastIndexOf("\n", offset) + 1;
    const linePrefix = working.slice(lineStart, offset + before.length);
    if (/^[A-Za-z0-9+/_-]{15,}$/.test(linePrefix.trim())) return match;
    changed = true;
    return before;
  });

  const hasQpSignal =
    changed ||
    /=3[Dd]/.test(working) ||
    /(?:=[0-9A-Fa-f]{2}){2,}/.test(working) ||
    /=[0-9A-Fa-f]*[A-Fa-f][0-9A-Fa-f]*/.test(working);

  if (hasQpSignal) {
    working = working.replace(/(?:=[0-9A-Fa-f]{2})+/g, (run, offset: number) => {
      const pairCount = run.length / 3;
      if (pairCount === 1) {
        const prevChar = offset > 0 ? working[offset - 1]! : "";
        const nextChar = working[offset + run.length] ?? "";
        const hexDigits = run.slice(1);
        if (
          /^[0-9]{2}$/.test(hexDigits) &&
          /[A-Za-z0-9_]/.test(prevChar) &&
          !/[A-Za-z=]/.test(nextChar)
        ) {
          return run;
        }
      }
      const bytes = new Uint8Array(pairCount);
      for (let i = 0; i < pairCount; i += 1) {
        bytes[i] = Number.parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16);
      }
      let decoded: string;
      try {
        decoded = utf8FatalDecoder.decode(bytes);
      } catch {
        return run;
      }
      for (const ch of decoded) {
        const cp = ch.codePointAt(0)!;
        const printable = cp === 0x09 || cp === 0x0a || cp === 0x0d || (cp >= 0x20 && cp !== 0x7f);
        if (!printable) return run;
      }
      changed = true;
      return decoded;
    });
  }

  if (!changed || working === text) return undefined;
  return working;
}

function looksLikeBase64Chunk(token: string): boolean {
  if (token.length < 4) return false;
  return /[0-9+/_=]/.test(token) || /[a-z][A-Z]/.test(token) || /[A-Z]{2}/.test(token);
}

function extractSpacedBase64Candidates(run: string): string[] {
  const tokens = run.split(/[ \t\r\n]+/).filter((t) => t.length > 0);
  if (tokens.length < 2) return [];
  const candidates: string[] = [tokens.join("")];

  let start = 0;
  while (start < tokens.length) {
    if (!looksLikeBase64Chunk(tokens[start]!)) {
      start += 1;
      continue;
    }
    let end = start + 1;
    while (end < tokens.length && looksLikeBase64Chunk(tokens[end]!)) {
      end += 1;
    }
    if (end - start >= 2) {
      candidates.push(tokens.slice(start, end).join(""));
      if (end < tokens.length && tokens[end]!.length < tokens[start]!.length) {
        candidates.push(tokens.slice(start, end + 1).join(""));
      }
    }
    start = end;
  }

  let idx = 0;
  while (idx + 1 < tokens.length) {
    const chunkLen = tokens[idx]!.length;
    if (chunkLen < 4) {
      idx += 1;
      continue;
    }
    let end = idx + 1;
    while (end < tokens.length && tokens[end]!.length === chunkLen) {
      end += 1;
    }
    if (end - idx >= 2) {
      const sliceEnd = end < tokens.length && tokens[end]!.length <= chunkLen ? end + 1 : end;
      const slice = tokens.slice(idx, sliceEnd);
      if (slice.some(looksLikeBase64Chunk)) {
        candidates.push(slice.join(""));
      }
      idx = end;
    } else {
      idx += 1;
    }
  }

  return candidates;
}

function extractBase64Texts(text: string, maxDecodedChars: number): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let budget = maxDecodedChars;

  const push = (candidate: string) => {
    if (budget <= 0) return;
    const decoded = tryDecodeBase64Token(candidate);
    if (!decoded || seen.has(decoded)) return;
    seen.add(decoded);
    results.push(decoded);
    budget -= decoded.length;
  };

  for (const match of text.matchAll(DATA_BASE64)) {
    if (budget <= 0) break;
    if (match[1]) push(match[1]);
  }

  if (budget > 0 && text.includes("\n")) {
    for (const match of text.matchAll(MULTILINE_BASE64)) {
      if (budget <= 0) break;
      if (match[1]) push(match[1]);
    }
  }

  if (budget > 0 && /[ \t\r\n]/.test(text)) {
    for (const match of text.matchAll(SPACED_BASE64_RUN)) {
      if (budget <= 0) break;
      if (!match[1]) continue;
      for (const candidate of extractSpacedBase64Candidates(match[1])) {
        push(candidate);
        if (budget <= 0) break;
      }
    }
  }

  for (const match of text.matchAll(BASE64_TOKEN)) {
    if (budget <= 0) break;
    if (match[1]) push(match[1]);
  }
  return results;
}

function collectRawStrings(
  value: unknown,
  out: string[],
  maxChars: number,
  state: { chars: number; seen: Set<string>; visited: WeakSet<object> },
  depth = 0,
): void {
  if (state.chars > maxChars || depth > MAX_WALK_DEPTH) return;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === BINARY_OMITTED_MARKER) return;
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object") {
          collectRawStrings(parsed, out, maxChars, state, depth + 1);
          return;
        }
      } catch {
        // Not valid JSON; collect as plain string below.
      }
    }
    if (state.seen.has(trimmed)) return;
    state.seen.add(trimmed);
    out.push(trimmed);
    state.chars += trimmed.length;
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if (state.visited.has(value)) return;
  state.visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (state.chars > maxChars) return;
      collectRawStrings(item, out, maxChars, state, depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (state.chars > maxChars) return;
    if (/\s/.test(key) || key.length >= 24) {
      collectRawStrings(key, out, maxChars, state, depth + 1);
    }
    collectRawStrings(child, out, maxChars, state, depth + 1);
  }
}

export function buildResultScreenPayload(result: CallToolResult): Record<string, unknown> {
  const content = Array.isArray(result.content) ? result.content : [];
  const filteredContent =
    result.structuredContent !== undefined
      ? content.filter((block) => {
          if (!isPlainTextBlock(block)) return true;
          try {
            return !isDeepStrictEqual(JSON.parse(block.text), result.structuredContent);
          } catch {
            return true;
          }
        })
      : content;
  return {
    ...(filteredContent.length > 0 ? { content: filteredContent } : {}),
    ...(result.structuredContent !== undefined
      ? { structuredContent: result.structuredContent }
      : {}),
    ...(result._meta !== undefined ? { _meta: result._meta } : {}),
  };
}

type ExtractedDocument =
  | { status: "ok"; text: string }
  | { status: "too_large" }
  | { status: "decode_depth_exceeded" };

export function extractScreenDocument(value: unknown, maxTotalChars: number): ExtractedDocument {
  const limit = maxTotalChars + 1;
  const rawParts: string[] = [];
  const state = { chars: 0, seen: new Set<string>(), visited: new WeakSet<object>() };
  collectRawStrings(value, rawParts, limit, state);
  if (state.chars > maxTotalChars) return { status: "too_large" };
  if (rawParts.length === 0) return { status: "ok", text: "" };

  const original = rawParts.join("\n");
  if (original.length > maxTotalChars) return { status: "too_large" };

  const decodedParts: string[] = [];
  const seenDecoded = new Set<string>(rawParts);
  seenDecoded.add(original);
  let remaining = maxTotalChars - original.length;

  let frontier = rawParts;
  for (
    let pass = 0;
    pass <= MAX_DECODE_PASSES && remaining >= 0 && frontier.length > 0;
    pass += 1
  ) {
    const nextEntries: Array<{ label: string; text: string }> = [];
    const seenThisPass = new Set<string>();
    const enqueue = (label: string, text: string) => {
      const clean = text.trim();
      if (!clean || seenDecoded.has(clean) || seenThisPass.has(clean)) return;
      seenThisPass.add(clean);
      nextEntries.push({ label, text: clean });
    };

    for (const item of frontier) {
      if (remaining < 0) break;

      for (const smuggled of decodeVariationSelectors(item)) {
        enqueue("Decoded Variation Selectors", smuggled);
      }

      const normalized = normalizeText(item);
      if (normalized !== item) {
        enqueue("Normalized", normalized);
      }

      const html = extractHtmlText(item);
      if (html) {
        enqueue("Decoded HTML", html);
      }

      const qp = decodeQuotedPrintableOnce(item);
      if (qp) {
        enqueue("Decoded Quoted-Printable", qp);
      }

      const urlDecoded = decodeUrlTextOnce(item);
      if (urlDecoded) {
        enqueue("Decoded URL", urlDecoded);
      }

      const base64Items = extractBase64Texts(item, Math.max(remaining + 64, 0));
      for (const decoded of base64Items) {
        enqueue("Decoded Base64", decoded);
      }
    }

    if (nextEntries.length === 0) break;
    if (pass === MAX_DECODE_PASSES) {
      return { status: "decode_depth_exceeded" };
    }

    const nextFrontier: string[] = [];
    for (const entry of nextEntries) {
      seenDecoded.add(entry.text);
      const block = `[${entry.label}]\n${entry.text}`;
      decodedParts.push(block);
      remaining -= block.length + 2;
      nextFrontier.push(entry.text);
      if (remaining < 0) return { status: "too_large" };
    }
    frontier = nextFrontier;
  }

  if (remaining < 0) return { status: "too_large" };
  const combined =
    decodedParts.length > 0 ? `${original}\n\n${decodedParts.join("\n\n")}` : original;
  if (combined.length > maxTotalChars) return { status: "too_large" };
  return { status: "ok", text: combined };
}

function endForUtf8Bytes(
  text: string,
  start: number,
  maxEnd: number,
  maxUtf8Bytes: number,
): number {
  const slice = text.slice(start, maxEnd);
  if (Buffer.byteLength(slice, "utf8") <= maxUtf8Bytes) return maxEnd;
  let lo = start + 1;
  let hi = maxEnd;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (Buffer.byteLength(text.slice(start, mid), "utf8") <= maxUtf8Bytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(start + 1, lo);
}

export function chunkScreenText(
  text: string,
  chunkChars = DEFAULT_CHUNK_CHARS,
  overlapChars = DEFAULT_OVERLAP_CHARS,
): string[] {
  if (!text) return [];
  const maxUtf8Bytes = Math.max(chunkChars, DEFAULT_CHUNK_MAX_UTF8_BYTES);
  if (text.length <= chunkChars && Buffer.byteLength(text, "utf8") <= maxUtf8Bytes) return [text];
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(chunkChars / 2)));
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const charEnd = Math.min(text.length, start + chunkChars);
    const end = endForUtf8Bytes(text, start, charEnd, maxUtf8Bytes);
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
    const nextStart = end - Math.min(safeOverlap, Math.floor((end - start) / 2));
    start = Math.max(start + 1, nextStart);
  }
  return chunks;
}
