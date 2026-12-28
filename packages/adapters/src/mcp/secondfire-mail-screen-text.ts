import { isDeepStrictEqual } from "node:util";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { isRecord } from "@secondfire/core";
import {
  decodeQuotedPrintableOnce,
  decodeUrlTextOnce,
  decodeVariationSelectors,
  extractBase64Texts,
  normalizeText,
  tryDecodeBase64Token,
  VALID_BASE64_TOKEN,
} from "./secondfire-mail-screen-decode.js";
import { extractHtmlText } from "./secondfire-mail-screen-html.js";

/**
 * Chunk and total-size limits calibrated against Model Armor's 65,536-token unary cutoff and
 * Secondfire's 1 MB MCP payload ceiling (`MAX_RESULT_BYTES = 1_000_000`):
 * - 40,000 chars (capped at 48,000 UTF-8 bytes per chunk) stays mathematically <= 48,000 tokens
 *   even under worst-case 1-token-per-byte fallback.
 * - 2,000-char overlap (step 38,000) covers prompts straddling chunk boundaries.
 * - 1,000,000-char total cap (~27 chunks <= 28) accommodates threads with 3 realistic 150 KB HTML
 *   newsletters (~650-750 KB screened after in-place normalization, segment-only URL/QP decoding,
 *   deduplication, and binary Base64 stripping) as well as single 345 KB newsletters.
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

const DATA_BASE64_BINARY = /data:[^;,\s]{0,128};base64,([A-Za-z0-9+/_-]{32,}={0,2})/gi;
const MAXIMAL_INLINE_BINARY_RUN = /[A-Za-z0-9+/_=-]{256,}/g;

export function isPlainTextBlock(block: unknown): block is { type: "text"; text: string } {
  return isRecord(block) && block.type === "text" && typeof block.text === "string";
}

function isTextResourceBlock(block: unknown): block is {
  type: "resource";
  resource: { uri: string; text: string; mimeType?: string; blob?: undefined };
} {
  return (
    isRecord(block) &&
    block.type === "resource" &&
    isRecord(block.resource) &&
    typeof block.resource.uri === "string" &&
    typeof block.resource.text === "string" &&
    block.resource.blob === undefined
  );
}

export function appendTextNotice(result: CallToolResult, notice: string): CallToolResult {
  if (!notice) return result;
  return {
    ...result,
    content: [
      ...(Array.isArray(result.content) ? result.content : []),
      { type: "text", text: notice },
    ],
  };
}

export function normalizeRawToolResult(raw: {
  content?: unknown;
  structuredContent?: unknown;
  isError?: unknown;
  _meta?: unknown;
}): CallToolResult {
  return {
    content: Array.isArray(raw?.content) ? (raw.content as CallToolResult["content"]) : [],
    ...(raw?.structuredContent !== undefined
      ? { structuredContent: raw.structuredContent as Record<string, unknown> }
      : {}),
    ...(raw?.isError !== undefined ? { isError: raw.isError === true } : {}),
    ...(raw?._meta !== undefined ? { _meta: raw._meta as Record<string, unknown> } : {}),
  };
}

function isUnreadableBinaryBase64(candidate: string, minCompactLength: number): boolean {
  const compact = candidate.replace(/\s+/g, "");
  if (compact.length < minCompactLength || compact.length % 4 === 1) return false;
  if (!VALID_BASE64_TOKEN.test(compact)) return false;
  return tryDecodeBase64Token(compact) === undefined;
}

function isStandaloneBinaryBase64(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 128) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (VALID_BASE64_TOKEN.test(trimmed)) {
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
      const lastValid = last.length <= 76 && VALID_BASE64_TOKEN.test(last);
      if (prefixValid && lastValid) {
        return isUnreadableBinaryBase64(lines.join(""), 128);
      }
    }
  }
  return false;
}

function stripMimeBinaryBlocksLinear(text: string): { text: string; stripped: boolean } {
  const lines = text.split(/\r?\n/);
  let stripped = false;
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.length >= 60 && line.length <= 76 && /^[A-Za-z0-9+/_-]+$/.test(line)) {
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j]!.length >= 60 &&
        lines[j]!.length <= 76 &&
        /^[A-Za-z0-9+/_-]+$/.test(lines[j]!)
      ) {
        j += 1;
      }
      if (
        j < lines.length &&
        lines[j]!.length > 0 &&
        lines[j]!.length <= 76 &&
        VALID_BASE64_TOKEN.test(lines[j]!)
      ) {
        j += 1;
      }
      if (j - i >= 2) {
        const joined = lines.slice(i, j).join("");
        if (isUnreadableBinaryBase64(joined, 128)) {
          out.push(BINARY_OMITTED_MARKER);
          stripped = true;
        } else {
          for (let k = i; k < j; k += 1) out.push(lines[k]!);
        }
        i = j;
        continue;
      }
    }
    out.push(line);
    i += 1;
  }
  return stripped ? { text: out.join("\n"), stripped: true } : { text, stripped: false };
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
    const mimeStripped = stripMimeBinaryBlocksLinear(current);
    if (mimeStripped.stripped) {
      stripped = true;
      current = mimeStripped.text;
    }
  }

  if (current.length >= 256) {
    current = current.replace(MAXIMAL_INLINE_BINARY_RUN, (token: string, offset: number) => {
      if (!VALID_BASE64_TOKEN.test(token)) return token;
      const prevChar = offset > 0 ? current[offset - 1]! : "";
      if (prevChar && /[.:/?&]/.test(prevChar)) return token;
      const before = current.slice(Math.max(0, offset - 512), offset);
      const lastSpace = Math.max(
        before.lastIndexOf(" "),
        before.lastIndexOf("\n"),
        before.lastIndexOf("\t"),
        before.lastIndexOf('"'),
        before.lastIndexOf("'"),
      );
      const wordPrefix = before.slice(lastSpace + 1);
      if (/^https?:\/\//i.test(wordPrefix)) return token;
      if (!isUnreadableBinaryBase64(token, 256)) return token;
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

function sanitizeJsonOrPlainString(text: string): { text: string; stripped: boolean } {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        const innerState = { stripped: false, visited: new WeakMap<object, unknown>() };
        const cleaned = stripBinaryBase64Deep(parsed, innerState);
        if (innerState.stripped) return { text: JSON.stringify(cleaned), stripped: true };
        return { text, stripped: false };
      }
    } catch {
      // Not valid JSON; sanitize as plain text below.
    }
  }
  return stripBinaryBase64FromString(text, true);
}

export function sanitizeGmailResultForScreening(result: CallToolResult): {
  result: CallToolResult;
  strippedNonText: boolean;
} {
  const rawContent = Array.isArray(result.content) ? result.content : [];
  let strippedNonText = false;
  const nextContent: CallToolResult["content"] = [];

  for (const block of rawContent) {
    if (isPlainTextBlock(block)) {
      const cleaned = sanitizeJsonOrPlainString(block.text);
      if (cleaned.stripped) strippedNonText = true;
      const extraState = { stripped: false, visited: new WeakMap<object, unknown>() };
      const cleanedBlock: Record<string, unknown> = { type: "text", text: cleaned.text };
      for (const [key, val] of Object.entries(block)) {
        if (key === "type" || key === "text") continue;
        cleanedBlock[key] = stripBinaryBase64Deep(val, extraState);
      }
      if (extraState.stripped) strippedNonText = true;
      nextContent.push(cleanedBlock as CallToolResult["content"][number]);
      continue;
    }
    if (isTextResourceBlock(block)) {
      const cleaned = sanitizeJsonOrPlainString(block.resource.text);
      if (cleaned.stripped) strippedNonText = true;
      const resourceState = { stripped: false, visited: new WeakMap<object, unknown>() };
      const cleanedResource: Record<string, unknown> = {
        uri: block.resource.uri,
        text: cleaned.text,
      };
      for (const [key, val] of Object.entries(block.resource)) {
        if (key === "uri" || key === "text") continue;
        cleanedResource[key] = stripBinaryBase64Deep(val, resourceState);
      }
      if (resourceState.stripped) strippedNonText = true;
      const blockState = { stripped: false, visited: new WeakMap<object, unknown>() };
      const cleanedBlock: Record<string, unknown> = {
        type: "resource",
        resource: cleanedResource,
      };
      for (const [key, val] of Object.entries(block)) {
        if (key === "type" || key === "resource") continue;
        cleanedBlock[key] = stripBinaryBase64Deep(val, blockState);
      }
      if (blockState.stripped) strippedNonText = true;
      nextContent.push(cleanedBlock as CallToolResult["content"][number]);
      continue;
    }
    strippedNonText = true;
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

function collectRawStrings(
  value: unknown,
  out: string[],
  smuggledOut: string[],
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
          collectRawStrings(parsed, out, smuggledOut, maxChars, state, depth + 1);
          return;
        }
      } catch {
        // Not valid JSON; collect as plain string below.
      }
    }
    for (const smuggled of decodeVariationSelectors(trimmed)) {
      const cleanSmuggled = normalizeText(smuggled).trim();
      if (cleanSmuggled) smuggledOut.push(cleanSmuggled);
    }
    const normalized = normalizeText(trimmed).trim();
    if (!normalized || state.seen.has(normalized)) return;
    state.seen.add(normalized);
    out.push(normalized);
    state.chars += normalized.length;
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if (state.visited.has(value)) return;
  state.visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (state.chars > maxChars) return;
      collectRawStrings(item, out, smuggledOut, maxChars, state, depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (state.chars > maxChars) return;
    collectRawStrings(key, out, smuggledOut, maxChars, state, depth + 1);
    collectRawStrings(child, out, smuggledOut, maxChars, state, depth + 1);
  }
}

function isJsonEqual(text: string, target: unknown): boolean {
  try {
    return isDeepStrictEqual(JSON.parse(text), target);
  } catch {
    return false;
  }
}

export function buildResultScreenPayload(result: CallToolResult): unknown[] {
  const content = Array.isArray(result.content) ? result.content : [];
  const parts: unknown[] = [];

  for (const block of content) {
    if (isPlainTextBlock(block)) {
      const duplicatesStructured =
        result.structuredContent !== undefined && isJsonEqual(block.text, result.structuredContent);
      if (!duplicatesStructured) parts.push(block.text);
      for (const [key, val] of Object.entries(block)) {
        if (key === "type" || key === "text") continue;
        parts.push({ [key]: val });
      }
    } else if (isTextResourceBlock(block)) {
      parts.push(block.resource);
      for (const [key, val] of Object.entries(block)) {
        if (key === "type" || key === "resource") continue;
        parts.push({ [key]: val });
      }
    } else {
      parts.push(block);
    }
  }
  if (result.structuredContent !== undefined) parts.push(result.structuredContent);
  if (result._meta !== undefined) parts.push(result._meta);
  for (const [key, val] of Object.entries(result)) {
    if (key === "content" || key === "structuredContent" || key === "isError" || key === "_meta") {
      continue;
    }
    parts.push({ [key]: val });
  }
  return parts;
}

type ExtractedDocument =
  | { status: "ok"; text: string }
  | { status: "too_large" }
  | { status: "unscreenable"; reason: "decode_depth_exceeded" | "attribute_limit_exceeded" };

export function extractScreenDocument(value: unknown, maxTotalChars: number): ExtractedDocument {
  const limit = maxTotalChars + 1;
  const rawParts: string[] = [];
  const smuggledParts: string[] = [];
  const state = { chars: 0, seen: new Set<string>(), visited: new WeakSet<object>() };
  collectRawStrings(value, rawParts, smuggledParts, limit, state);
  if (state.chars > maxTotalChars) return { status: "too_large" };
  if (rawParts.length === 0 && smuggledParts.length === 0) return { status: "ok", text: "" };

  const original = rawParts.join("\n");
  if (original.length > maxTotalChars) return { status: "too_large" };

  const decodedParts: string[] = [];
  const seenDecoded = new Set<string>(rawParts);
  seenDecoded.add(original);
  const seenSegmentTokens = new Set<string>();
  let remaining = maxTotalChars - original.length;

  let frontier: string[] = [...rawParts];
  for (const smuggled of smuggledParts) {
    if (seenDecoded.has(smuggled)) continue;
    seenDecoded.add(smuggled);
    const block = `[Decoded Variation Selectors]\n${smuggled}`;
    decodedParts.push(block);
    remaining -= block.length + 2;
    frontier.push(smuggled);
    if (remaining < 0) return { status: "too_large" };
  }

  for (
    let pass = 0;
    pass <= MAX_DECODE_PASSES && remaining >= 0 && frontier.length > 0;
    pass += 1
  ) {
    const nextEntries: Array<{ label: string; text: string }> = [];
    const seenThisPass = new Set<string>();
    const enqueue = (label: string, text: string) => {
      const clean = normalizeText(text).trim();
      if (!clean || seenDecoded.has(clean) || seenThisPass.has(clean)) return;
      seenThisPass.add(clean);
      nextEntries.push({ label, text: clean });
    };

    for (const item of frontier) {
      if (remaining < 0) break;

      const html = extractHtmlText(item);
      if (html.status === "attribute_limit_exceeded") {
        return { status: "unscreenable", reason: "attribute_limit_exceeded" };
      }
      if (html.status === "ok") {
        enqueue("Decoded HTML", html.text);
      }

      const qp = decodeQuotedPrintableOnce(item, seenSegmentTokens);
      if (qp) {
        enqueue("Decoded Quoted-Printable", qp);
      }

      const urlDecoded = decodeUrlTextOnce(item, seenSegmentTokens);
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
      return { status: "unscreenable", reason: "decode_depth_exceeded" };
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
    decodedParts.length > 0
      ? original
        ? `${original}\n\n${decodedParts.join("\n\n")}`
        : decodedParts.join("\n\n")
      : original;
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

const SAFE_COLLECTION_STRING_KEYS = new Set([
  "id",
  "threadId",
  "historyId",
  "nextPageToken",
  "pageToken",
]);
const SAFE_COLLECTION_NUMBER_KEYS = new Set(["resultSizeEstimate", "total", "totalCount", "count"]);
const SAFE_COLLECTION_BOOL_KEYS = new Set(["hasMore"]);
const DROPPED_COLLECTION_DERIVED_KEYS = new Set(["snippet"]);
const SAFE_OPAQUE_TOKEN = /^[A-Za-z0-9_.:/+=-]{0,256}$/;

function sanitizeSafeOuterMetadata(
  container: Record<string, unknown>,
  listKey: string,
): Record<string, unknown> | undefined {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(container)) {
    if (key === listKey) continue;
    if (DROPPED_COLLECTION_DERIVED_KEYS.has(key)) continue;
    if (value === undefined || value === null) continue;
    if (SAFE_COLLECTION_STRING_KEYS.has(key)) {
      if (typeof value !== "string" || !SAFE_OPAQUE_TOKEN.test(value)) return undefined;
      safe[key] = value;
      continue;
    }
    if (SAFE_COLLECTION_NUMBER_KEYS.has(key)) {
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      safe[key] = value;
      continue;
    }
    if (SAFE_COLLECTION_BOOL_KEYS.has(key)) {
      if (typeof value !== "boolean") return undefined;
      safe[key] = value;
      continue;
    }
    return undefined;
  }
  return safe;
}

interface CollectionHandle {
  items: unknown[];
  rebuild(kept: unknown[], notices: string[]): CallToolResult;
}

function findCollection(root: unknown):
  | {
      items: unknown[];
      replace(kept: unknown[]): unknown;
    }
  | undefined {
  if (Array.isArray(root)) {
    return root.length >= 2 ? { items: root, replace: (kept) => kept } : undefined;
  }
  if (!isRecord(root)) return undefined;

  const candidates: Array<{
    items: unknown[];
    replace(kept: unknown[]): unknown;
  }> = [];

  for (const key of ["messages", "threads", "items"] as const) {
    const value = root[key];
    if (Array.isArray(value)) {
      const safeRoot = sanitizeSafeOuterMetadata(root, key);
      if (!safeRoot) return undefined;
      candidates.push({
        items: value,
        replace: (kept) => ({ ...safeRoot, [key]: kept }),
      });
    }
  }
  if (isRecord(root.thread) && Array.isArray(root.thread.messages)) {
    const safeRoot = sanitizeSafeOuterMetadata(root, "thread");
    const safeThread = sanitizeSafeOuterMetadata(root.thread, "messages");
    if (!safeRoot || !safeThread) return undefined;
    const threadMessages: unknown[] = root.thread.messages;
    candidates.push({
      items: threadMessages,
      replace: (kept) => ({ ...safeRoot, thread: { ...safeThread, messages: kept } }),
    });
  }
  if (isRecord(root.result)) {
    const nested = root.result;
    for (const key of ["messages", "threads", "items"] as const) {
      const value = nested[key];
      if (Array.isArray(value)) {
        const safeRoot = sanitizeSafeOuterMetadata(root, "result");
        const safeNested = sanitizeSafeOuterMetadata(nested, key);
        if (!safeRoot || !safeNested) return undefined;
        candidates.push({
          items: value,
          replace: (kept) => ({ ...safeRoot, result: { ...safeNested, [key]: kept } }),
        });
      }
    }
  }

  if (candidates.length !== 1 || candidates[0]!.items.length < 2) return undefined;
  return candidates[0];
}

export function decomposeGmailCollection(result: CallToolResult): CollectionHandle | undefined {
  if (result.isError) return undefined;
  if (result._meta !== undefined && Object.keys(result._meta).length > 0) return undefined;
  const content = Array.isArray(result.content) ? result.content : [];

  if (result.structuredContent !== undefined) {
    const collection = findCollection(result.structuredContent);
    if (!collection) return undefined;
    let hadDuplicateText = false;
    for (const block of content) {
      if (!isPlainTextBlock(block)) return undefined;
      let parsed: unknown;
      try {
        parsed = JSON.parse(block.text);
      } catch {
        return undefined;
      }
      if (!isDeepStrictEqual(parsed, result.structuredContent)) return undefined;
      hadDuplicateText = true;
    }
    return {
      items: collection.items,
      rebuild: (kept, notices) => {
        const filteredStructured = collection.replace(kept) as Record<string, unknown>;
        const nextContent: CallToolResult["content"] = [];
        if (hadDuplicateText) {
          nextContent.push({ type: "text", text: JSON.stringify(filteredStructured) });
        }
        for (const notice of notices) {
          if (notice) nextContent.push({ type: "text", text: notice });
        }
        return {
          ...result,
          content: nextContent,
          structuredContent: filteredStructured,
        };
      },
    };
  }

  if (content.length === 1 && isPlainTextBlock(content[0])) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content[0].text);
    } catch {
      return undefined;
    }
    const collection = findCollection(parsed);
    if (!collection) return undefined;
    return {
      items: collection.items,
      rebuild: (kept, notices) => {
        const filteredJson = collection.replace(kept);
        const nextContent: CallToolResult["content"] = [
          { type: "text", text: JSON.stringify(filteredJson) },
        ];
        for (const notice of notices) {
          if (notice) nextContent.push({ type: "text", text: notice });
        }
        return {
          ...result,
          content: nextContent,
        };
      },
    };
  }

  if (content.length >= 2 && content.every((b) => isPlainTextBlock(b) || isTextResourceBlock(b))) {
    return {
      items: content,
      rebuild: (kept, notices) => {
        const nextContent = [...(kept as CallToolResult["content"])];
        for (const notice of notices) {
          if (notice) nextContent.push({ type: "text", text: notice });
        }
        return {
          ...result,
          content: nextContent,
        };
      },
    };
  }

  return undefined;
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
