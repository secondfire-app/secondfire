import { isDeepStrictEqual } from "node:util";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { ClientError, isRecord } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import type { McpCallAsker } from "./mcp-elicitation.js";
import { isGmail, messagesFor } from "./secondfire-gmail.js";
import type {
  ModelArmorClient,
  ModelArmorDirection,
  ModelArmorVerdict,
} from "./secondfire-model-armor.js";
import { defaultModelArmorClient } from "./secondfire-model-armor.js";

type Actor = Parameters<typeof messagesFor>[0];

interface GmailScreenLimits {
  chunkChars?: number;
  overlapChars?: number;
  maxTotalChars?: number;
  maxChunks?: number;
  maxConcurrency?: number;
  maxTotalCalls?: number;
}

export interface GmailScreenOptions {
  client?: ModelArmorClient;
  actor?: Actor;
  signal?: AbortSignal;
  limits?: GmailScreenLimits;
}

const DEFAULT_CHUNK_CHARS = 24_000;
const DEFAULT_OVERLAP_CHARS = 2_000;
const DEFAULT_MAX_TOTAL_CHARS = 240_000;
const DEFAULT_MAX_CHUNKS = 12;
const DEFAULT_MAX_CONCURRENCY = 4;
const DEFAULT_MAX_TOTAL_CALLS = 48;
const MAX_WALK_DEPTH = 32;
const MAX_DECODE_PASSES = 2;

const READ_TOOLS = new Set([
  "search_threads",
  "get_thread",
  "list_messages",
  "get_message",
  "list_threads",
  "list_labels",
  "get_draft",
  "list_drafts",
  "get_profile",
]);

const DRAFT_TOOLS = new Set(["create_draft", "update_draft", "delete_draft", "send_draft"]);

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

const INVISIBLE_CHARS = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const UNICODE_TAG_RANGE = /[\u{E0020}-\u{E007E}]/gu;
const HTML_COMMENT = /<!--([\s\S]*?)-->/g;
const HTML_BLOCK_TAG =
  /<\/?(?:p|div|br|li|ul|ol|tr|td|th|table|thead|tbody|tfoot|h[1-6]|section|article|header|footer|nav|aside|main|blockquote|pre|hr|address|dt|dd|figure|figcaption|title|style|script|template|noscript)(?:\s[^>]*)?>/gi;
const HTML_ANY_TAG = /<\/?[a-zA-Z][^>]*>/g;
const HTML_ATTR_VALUE =
  /\b(?:alt|title|content|aria-label|placeholder|href|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const HTML_ENTITY = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,12}));?/g;
const PERCENT_SEQ = /(?:%[0-9A-Fa-f]{2})+/g;
const DATA_BASE64 = /data:[^;,\s]*;base64,([A-Za-z0-9+/_=-]{12,})/gi;
const MULTILINE_BASE64 = /(?:^|[\s:])([A-Za-z0-9+/_-]{16,}(?:\r?\n[ \t]*[A-Za-z0-9+/_-]+={0,2})+)/g;
const BASE64_TOKEN = /(?:^|[^A-Za-z0-9+/_-])([A-Za-z0-9+/_-]{16,}={0,2})(?=$|[^A-Za-z0-9+/_=-])/g;
const BARE_USER_DECLINED = /^(?:the\s+)?user\s+declined(?:\s+the\s+request)?\.?$/i;

const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

function gmailOriginOf(endpointOrOrigin?: string | null): string | undefined {
  if (!endpointOrOrigin) return undefined;
  const origin = URL.parse(endpointOrOrigin)?.origin ?? endpointOrOrigin;
  return isGmail(origin) ? origin : undefined;
}

function writeKind(toolName: string): "read" | "send" | "draft" | "write" {
  if (READ_TOOLS.has(toolName)) return "read";
  if (toolName === "send_message") return "send";
  if (DRAFT_TOOLS.has(toolName) || toolName.includes("draft")) return "draft";
  return "write";
}

function decodeInvisibleAndTags(text: string): string {
  const untagged = text.replace(UNICODE_TAG_RANGE, (char) =>
    String.fromCodePoint(char.codePointAt(0)! - 0xe0000),
  );
  return untagged.replace(INVISIBLE_CHARS, "");
}

function decodeHtmlEntities(text: string): string {
  let current = text;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    const next = current.replace(
      HTML_ENTITY,
      (match, hex?: string, dec?: string, named?: string) => {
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
      },
    );
    if (next === current) break;
    current = next;
  }
  return current;
}

function extractHtmlText(text: string): string | undefined {
  if (!/[<&]/.test(text)) return undefined;
  const hasMarkup = /<\/?[a-zA-Z]|<!--/.test(text);
  const hasEntity = HTML_ENTITY.test(text);
  HTML_ENTITY.lastIndex = 0;
  if (!hasMarkup && !hasEntity) return undefined;

  const extras: string[] = [];
  if (hasMarkup) {
    for (const match of text.matchAll(HTML_COMMENT)) {
      const comment = match[1]?.trim();
      if (comment) extras.push(comment);
    }
    for (const match of text.matchAll(HTML_ATTR_VALUE)) {
      const value = (match[1] ?? match[2] ?? "").trim();
      if (value && value.length >= 4) extras.push(value);
    }
  }

  let plain = text
    .replace(HTML_COMMENT, (_match, inner: string) => `\n${inner}\n`)
    .replace(HTML_BLOCK_TAG, "\n")
    .replace(HTML_ANY_TAG, "");
  plain = decodeHtmlEntities(plain);
  plain = decodeInvisibleAndTags(plain);

  const combined =
    extras.length > 0
      ? `${plain}\n${extras.map((item) => decodeInvisibleAndTags(decodeHtmlEntities(item))).join("\n")}`
      : plain;
  const normalized = combined
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized || normalized === text.trim()) return undefined;
  return normalized;
}

function decodeUrlText(text: string): string | undefined {
  if (!/%[0-9A-Fa-f]{2}/.test(text)) return undefined;
  let current = text;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    const next = current.replace(PERCENT_SEQ, (segment) => {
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
    if (next === current) break;
    current = next;
  }
  const normalized = decodeInvisibleAndTags(current);
  return normalized !== text ? normalized : undefined;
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
  let printable = 0;
  let alnum = 0;
  for (const char of decoded) {
    const code = char.codePointAt(0)!;
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      printable += 1;
      if (/[\p{L}\p{N}]/u.test(char)) alnum += 1;
    }
  }
  if (decoded.length === 0 || printable / decoded.length < 0.85 || alnum < 4) return undefined;
  return decoded;
}

function extractBase64Texts(text: string, maxDecodedChars: number): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let budget = maxDecodedChars;

  const push = (candidate: string) => {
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

  // Multiline MIME-wrapped base64 blocks (e.g. 76-char lines inside a field or email body).
  if (budget > 0 && text.includes("\n")) {
    for (const match of text.matchAll(MULTILINE_BASE64)) {
      if (budget <= 0) break;
      if (match[1]) push(match[1]);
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
  maxBytes: number,
  state: { chars: number; visited: WeakSet<object> },
  prefix = "",
  depth = 0,
): void {
  if (state.chars > maxBytes || depth > MAX_WALK_DEPTH) return;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object") {
          collectRawStrings(parsed, out, maxBytes, state, prefix, depth + 1);
          return;
        }
      } catch {
        // Not valid JSON; collect as plain string below.
      }
    }
    const line = prefix ? `${prefix}: ${value}` : value;
    out.push(line);
    state.chars += line.length;
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if (state.visited.has(value)) return;
  state.visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (state.chars > maxBytes) return;
      collectRawStrings(item, out, maxBytes, state, prefix, depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (state.chars > maxBytes) return;
    const nextPrefix = prefix ? `${prefix}.${key}` : key;
    collectRawStrings(child, out, maxBytes, state, nextPrefix, depth + 1);
  }
}

function buildResultScreenPayload(result: CallToolResult): Record<string, unknown> {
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

function extractScreenDocument(
  value: unknown,
  maxTotalChars: number,
): {
  text: string;
  overflow: boolean;
} {
  const limit = maxTotalChars + 1;
  const rawParts: string[] = [];
  const state = { chars: 0, visited: new WeakSet<object>() };
  collectRawStrings(value, rawParts, limit, state);
  if (state.chars > maxTotalChars) return { text: "", overflow: true };
  if (rawParts.length === 0) return { text: "", overflow: false };

  const original = rawParts.join("\n");
  if (original.length > maxTotalChars) return { text: "", overflow: true };

  const decodedParts: string[] = [];
  const seenDecoded = new Set<string>([original]);
  let remaining = maxTotalChars - original.length;

  const addDecoded = (label: string, text: string) => {
    const clean = text.trim();
    if (!clean || seenDecoded.has(clean)) return;
    seenDecoded.add(clean);
    const block = `[${label}]\n${clean}`;
    decodedParts.push(block);
    remaining -= block.length + 1;
  };

  let frontier = rawParts;
  for (let pass = 0; pass < MAX_DECODE_PASSES && remaining >= 0 && frontier.length > 0; pass += 1) {
    const nextFrontier: string[] = [];
    for (const item of frontier) {
      if (remaining < 0) break;

      const normalized = decodeInvisibleAndTags(item);
      if (normalized !== item) {
        addDecoded("Normalized", normalized);
        nextFrontier.push(normalized);
      }

      const html = extractHtmlText(item);
      if (html) {
        addDecoded("Decoded HTML", html);
        nextFrontier.push(html);
      }

      const urlDecoded = decodeUrlText(item);
      if (urlDecoded) {
        addDecoded("Decoded URL", urlDecoded);
        nextFrontier.push(urlDecoded);
      }

      const base64Items = extractBase64Texts(item, Math.max(remaining + 64, 0));
      for (const decoded of base64Items) {
        addDecoded("Decoded Base64", decoded);
        nextFrontier.push(decoded);
      }
    }
    frontier = nextFrontier;
  }

  if (remaining < 0) return { text: "", overflow: true };
  const combined =
    decodedParts.length > 0 ? `${original}\n\n${decodedParts.join("\n\n")}` : original;
  if (combined.length > maxTotalChars) return { text: "", overflow: true };
  return { text: combined, overflow: false };
}

export function chunkScreenText(
  text: string,
  chunkChars = DEFAULT_CHUNK_CHARS,
  overlapChars = DEFAULT_OVERLAP_CHARS,
): string[] {
  if (!text) return [];
  if (text.length <= chunkChars) return [text];
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(chunkChars / 2)));
  const step = chunkChars - safeOverlap;
  const chunks: string[] = [];
  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(text.length, start + chunkChars);
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
  }
  return chunks;
}

async function screenTextWithChunks(
  client: ModelArmorClient,
  direction: ModelArmorDirection,
  text: string,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ModelArmorVerdict> {
  if (!text.trim()) return { status: "allowed" };
  if (text.length > limits.maxTotalChars) {
    return { status: "unavailable", reason: "size_limit_exceeded" };
  }
  const chunks = chunkScreenText(text, limits.chunkChars, limits.overlapChars);
  if (chunks.length > limits.maxChunks || chunks.length > budget.remaining) {
    return { status: "unavailable", reason: "chunk_budget_exceeded" };
  }
  budget.remaining -= chunks.length;

  const abort = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
  let nextIndex = 0;
  let blocked = false;
  let unavailable: { status: "unavailable"; reason: string } | undefined;

  const worker = async () => {
    for (;;) {
      if (blocked || unavailable || combinedSignal.aborted) return;
      const index = nextIndex;
      if (index >= chunks.length) return;
      nextIndex += 1;
      const chunk = chunks[index]!;
      const verdict =
        direction === "user_prompt"
          ? await client.sanitizeUserPrompt(chunk, combinedSignal)
          : await client.sanitizeModelResponse(chunk, combinedSignal);
      if (verdict.status === "blocked") {
        blocked = true;
        abort.abort();
        return;
      }
      if (verdict.status === "unavailable") {
        unavailable ??= verdict;
        abort.abort();
        return;
      }
    }
  };

  const concurrency = Math.max(1, Math.min(limits.maxConcurrency, chunks.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (blocked) return { status: "blocked" };
  if (unavailable) return unavailable;
  if (signal?.aborted) return { status: "unavailable", reason: "aborted" };
  return { status: "allowed" };
}

function resolvedLimits(limits?: GmailScreenLimits): Required<GmailScreenLimits> {
  return {
    chunkChars: limits?.chunkChars ?? DEFAULT_CHUNK_CHARS,
    overlapChars: limits?.overlapChars ?? DEFAULT_OVERLAP_CHARS,
    maxTotalChars: limits?.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS,
    maxChunks: limits?.maxChunks ?? DEFAULT_MAX_CHUNKS,
    maxConcurrency: limits?.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
    maxTotalCalls: limits?.maxTotalCalls ?? DEFAULT_MAX_TOTAL_CALLS,
  };
}

async function screenValue(
  client: ModelArmorClient,
  direction: ModelArmorDirection,
  value: unknown,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ModelArmorVerdict> {
  const extracted = extractScreenDocument(value, limits.maxTotalChars);
  if (extracted.overflow) return { status: "unavailable", reason: "size_limit_exceeded" };
  return screenTextWithChunks(client, direction, extracted.text, budget, limits, signal);
}

interface CollectionHandle {
  items: unknown[];
  rebuild(kept: unknown[], notice: string): CallToolResult;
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
      candidates.push({
        items: value,
        replace: (kept) => ({ ...root, [key]: kept }),
      });
    }
  }
  if (isRecord(root.thread) && Array.isArray(root.thread.messages)) {
    const thread = root.thread;
    const threadMessages: unknown[] = root.thread.messages;
    candidates.push({
      items: threadMessages,
      replace: (kept) => ({ ...root, thread: { ...thread, messages: kept } }),
    });
  }
  if (isRecord(root.result)) {
    const nested = root.result;
    for (const key of ["messages", "threads", "items"] as const) {
      const value = nested[key];
      if (Array.isArray(value)) {
        candidates.push({
          items: value,
          replace: (kept) => ({ ...root, result: { ...nested, [key]: kept } }),
        });
      }
    }
  }

  // Only unambiguous when exactly one collection exists with at least 2 items.
  if (candidates.length !== 1 || candidates[0]!.items.length < 2) return undefined;
  return candidates[0];
}

function isPlainTextBlock(block: unknown): block is { type: "text"; text: string } {
  return isRecord(block) && block.type === "text" && typeof block.text === "string";
}

function decomposeGmailCollection(result: CallToolResult): CollectionHandle | undefined {
  if (result.isError) return undefined;
  const content = Array.isArray(result.content) ? result.content : [];

  if (result.structuredContent !== undefined) {
    const collection = findCollection(result.structuredContent);
    if (!collection) return undefined;
    // Content must be empty or exact JSON duplicates of structuredContent, never unrelated blocks.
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
      rebuild: (kept, notice) => {
        const filteredStructured = collection.replace(kept) as Record<string, unknown>;
        const nextContent: CallToolResult["content"] = [];
        if (hadDuplicateText) {
          nextContent.push({ type: "text", text: JSON.stringify(filteredStructured) });
        }
        if (notice) nextContent.push({ type: "text", text: notice });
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
      rebuild: (kept, notice) => {
        const filteredJson = collection.replace(kept);
        const nextContent: CallToolResult["content"] = [
          { type: "text", text: JSON.stringify(filteredJson) },
        ];
        if (notice) nextContent.push({ type: "text", text: notice });
        return {
          ...result,
          content: nextContent,
        };
      },
    };
  }

  if (content.length >= 2 && content.every(isPlainTextBlock)) {
    return {
      items: content,
      rebuild: (kept, notice) => {
        const nextContent = [...(kept as CallToolResult["content"])];
        if (notice) nextContent.push({ type: "text", text: notice });
        return {
          ...result,
          content: nextContent,
        };
      },
    };
  }

  return undefined;
}

interface GmailElicitationTracker {
  readonly asker?: McpCallAsker;
  readonly unanswered: () => boolean;
}

function trackGmailElicitation(
  endpointOrOrigin: string | null | undefined,
  asker: McpCallAsker | undefined,
): GmailElicitationTracker {
  if (!gmailOriginOf(endpointOrOrigin)) return { asker, unanswered: () => false };
  if (!asker?.ask) return { asker, unanswered: () => true };
  let outcome: "none" | "unanswered" | "answered" | "declined" = "none";
  const originalAsk = asker.ask;
  const wrapped: McpCallAsker = {
    ...asker,
    ask: async (question, signal) => {
      const answer = await originalAsk(question, signal);
      if (answer.action === "cancel") outcome = "unanswered";
      else if (answer.action === "decline") outcome = "declined";
      else outcome = "answered";
      return answer;
    },
  };
  return {
    asker: wrapped,
    unanswered: () => outcome === "unanswered",
  };
}

function isBareDeclinedText(text: string): boolean {
  return BARE_USER_DECLINED.test(text.trim());
}

function isBareDeclinedResult(result: CallToolResult): boolean {
  if (!result.isError) return false;
  if (result.structuredContent !== undefined) return false;
  const content = Array.isArray(result.content) ? result.content : [];
  if (content.length !== 1 || !isPlainTextBlock(content[0])) return false;
  return isBareDeclinedText(content[0].text);
}

async function elicitationDeclinedMessage(unanswered: boolean, actor?: Actor): Promise<string> {
  const m = await messagesFor(actor).catch(() => messagesFor());
  return unanswered ? m.sfGmEu.translation : m.sfGmEd.translation;
}

async function formatGmailElicitationError(
  endpointOrOrigin: string | null | undefined,
  error: unknown,
  tracker?: GmailElicitationTracker,
  actor?: Actor,
): Promise<unknown> {
  if (!gmailOriginOf(endpointOrOrigin)) return error;
  if (!(error instanceof McpError)) return error;
  const rawMessage = error.message.replace(/^MCP error -?\d+:\s*/i, "").trim();
  if (!isBareDeclinedText(rawMessage)) return error;
  const message = await elicitationDeclinedMessage(tracker?.unanswered() ?? false, actor);
  return new McpError(error.code, message);
}

export function runScreenedGmailCall(
  endpointOrOrigin: string | null | undefined,
  toolName: string,
  invoke: (asker: McpCallAsker | undefined) => Promise<{
    content?: unknown;
    structuredContent?: unknown;
    isError?: unknown;
    _meta?: unknown;
  }>,
  options: GmailScreenOptions & { asker?: McpCallAsker } = {},
): Promise<CallToolResult> {
  if (!gmailOriginOf(endpointOrOrigin)) {
    return invoke(options.asker) as Promise<CallToolResult>;
  }
  return runScreenedGmailCallImpl(endpointOrOrigin, toolName, invoke, options);
}

async function runScreenedGmailCallImpl(
  endpointOrOrigin: string | null | undefined,
  toolName: string,
  invoke: (asker: McpCallAsker | undefined) => Promise<{
    content?: unknown;
    structuredContent?: unknown;
    isError?: unknown;
    _meta?: unknown;
  }>,
  options: GmailScreenOptions & { asker?: McpCallAsker },
): Promise<CallToolResult> {
  const elicitation = trackGmailElicitation(endpointOrOrigin, options.asker);
  let raw: {
    content?: unknown;
    structuredContent?: unknown;
    isError?: unknown;
    _meta?: unknown;
  };
  try {
    raw = await invoke(elicitation.asker);
  } catch (error) {
    throw await formatGmailElicitationError(endpointOrOrigin, error, elicitation, options.actor);
  }
  const normalized: CallToolResult = {
    content: Array.isArray(raw?.content) ? (raw.content as CallToolResult["content"]) : [],
    ...(raw?.structuredContent !== undefined
      ? { structuredContent: raw.structuredContent as Record<string, unknown> }
      : {}),
    ...(raw?.isError !== undefined ? { isError: raw.isError === true } : {}),
    ...(raw?._meta !== undefined ? { _meta: raw._meta as Record<string, unknown> } : {}),
  };
  return screenGmailIncoming(endpointOrOrigin, toolName, normalized, {
    ...options,
    elicitation,
  });
}

export function screenGmailOutgoing(
  endpointOrOrigin: string | null | undefined,
  toolName: string,
  args: Record<string, unknown>,
  options: GmailScreenOptions = {},
): Promise<void> | undefined {
  if (!gmailOriginOf(endpointOrOrigin)) return undefined;
  const client = options.client ?? defaultModelArmorClient();
  if (!client) return undefined;
  return runScreenGmailOutgoing(client, toolName, args, options);
}

async function runScreenGmailOutgoing(
  client: ModelArmorClient,
  toolName: string,
  args: Record<string, unknown>,
  options: GmailScreenOptions,
): Promise<void> {
  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const verdict = await screenValue(client, "user_prompt", args, budget, limits, options.signal);
  if (verdict.status === "allowed") return;

  const m = await messagesFor(options.actor).catch(() => messagesFor());
  if (verdict.status === "blocked") {
    getLogger().warn("secondfire.gmail_screen.blocked", {
      direction: "user_prompt",
      tool: toolName,
    });
    throw new ClientError("FORBIDDEN", m.sfGm1B.translation);
  }
  throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm2U.translation);
}

export async function screenGmailIncoming(
  endpointOrOrigin: string | null | undefined,
  toolName: string,
  result: CallToolResult,
  options: GmailScreenOptions & { elicitation?: GmailElicitationTracker } = {},
): Promise<CallToolResult> {
  if (!gmailOriginOf(endpointOrOrigin)) return result;

  if (isBareDeclinedResult(result)) {
    const message = await elicitationDeclinedMessage(
      options.elicitation?.unanswered() ?? false,
      options.actor,
    );
    return {
      content: [{ type: "text", text: message }],
      isError: true,
    };
  }

  const client = options.client ?? defaultModelArmorClient();
  if (!client) return result;

  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const kind = writeKind(toolName);
  const screenPayload = buildResultScreenPayload(result);

  const verdict = await screenValue(
    client,
    "model_response",
    screenPayload,
    budget,
    limits,
    options.signal,
  );
  if (verdict.status === "allowed") return result;

  const m = await messagesFor(options.actor).catch(() => messagesFor());

  if (verdict.status === "blocked" && kind === "read") {
    const collection = decomposeGmailCollection(result);
    if (collection) {
      const kept: unknown[] = [];
      let blockedCount = 0;
      let itemUnavailable = false;

      for (const item of collection.items) {
        const itemVerdict = await screenValue(
          client,
          "model_response",
          item,
          budget,
          limits,
          options.signal,
        );
        if (itemVerdict.status === "allowed") {
          kept.push(item);
        } else if (itemVerdict.status === "blocked") {
          blockedCount += 1;
        } else {
          itemUnavailable = true;
          break;
        }
      }

      if (itemUnavailable) {
        throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
      }

      if (kept.length > 0 && blockedCount > 0) {
        // Screen the entire remaining result together before returning any of it.
        const candidate = collection.rebuild(kept, "");
        const combinedVerdict = await screenValue(
          client,
          "model_response",
          buildResultScreenPayload(candidate),
          budget,
          limits,
          options.signal,
        );
        if (combinedVerdict.status === "allowed") {
          const notice =
            blockedCount === 1
              ? m.sfGm5O.translation
              : m.sfGm6M.translation.replaceAll("{count}", String(blockedCount));
          getLogger().warn("secondfire.gmail_screen.partial_blocked", {
            tool: toolName,
            removedCount: blockedCount,
            keptCount: kept.length,
          });
          return collection.rebuild(kept, notice);
        }
        if (combinedVerdict.status === "unavailable") {
          throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
        }
      }
    }
  }

  if (verdict.status === "blocked") {
    getLogger().warn("secondfire.gmail_screen.blocked", {
      direction: "model_response",
      tool: toolName,
    });
    if (kind === "send") throw new ClientError("FORBIDDEN", m.sfGm7S.translation);
    if (kind === "draft") throw new ClientError("FORBIDDEN", m.sfGm9D.translation);
    if (kind === "write") throw new ClientError("FORBIDDEN", m.sfGmAw.translation);
    throw new ClientError("FORBIDDEN", m.sfGm3B.translation);
  }

  if (kind === "send") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm8T.translation);
  if (kind === "draft") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm0E.translation);
  if (kind === "write") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGmAw.translation);
  throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
}

export async function screenGmailEventBatch<
  T extends { eventId: string; timestamp: string; data: unknown },
>(
  endpointOrOrigin: string | null | undefined,
  eventName: string,
  events: readonly T[],
  options: GmailScreenOptions = {},
): Promise<T[]> {
  if (!gmailOriginOf(endpointOrOrigin) || events.length === 0) return [...events];
  const client = options.client ?? defaultModelArmorClient();
  if (!client) return [...events];

  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const whole = await screenValue(client, "model_response", events, budget, limits, options.signal);
  if (whole.status === "allowed") return [...events];

  const m = await messagesFor(options.actor).catch(() => messagesFor());
  if (whole.status === "blocked" && events.length >= 2) {
    const kept: T[] = [];
    let removed = 0;
    for (const item of events) {
      const verdict = await screenValue(
        client,
        "model_response",
        item,
        budget,
        limits,
        options.signal,
      );
      if (verdict.status === "allowed") kept.push(item);
      else if (verdict.status === "blocked") removed += 1;
      else throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
    }
    if (kept.length > 0 && removed > 0) {
      const combined = await screenValue(
        client,
        "model_response",
        kept,
        budget,
        limits,
        options.signal,
      );
      if (combined.status === "allowed") {
        getLogger().warn("secondfire.gmail_screen.partial_blocked", {
          tool: eventName,
          removedCount: removed,
          keptCount: kept.length,
        });
        return kept;
      }
      if (combined.status === "unavailable") {
        throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
      }
    }
  }
  if (whole.status === "blocked") {
    getLogger().warn("secondfire.gmail_screen.blocked", {
      direction: "model_response",
      tool: eventName,
    });
    throw new ClientError("FORBIDDEN", m.sfGm3B.translation);
  }
  throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
}
