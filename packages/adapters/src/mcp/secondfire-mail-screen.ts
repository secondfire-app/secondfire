import { isDeepStrictEqual } from "node:util";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { SseError } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { ClientError, isAbortError, isRecord, isTimeoutError } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import type { McpCallAsker } from "./mcp-elicitation.js";
import { McpOAuthRefusedError, McpReauthorizationRequiredError } from "./oauth/mcp-oauth-errors.js";
import { isGmail, messagesFor } from "./secondfire-gmail.js";
import {
  appendTextNotice,
  buildResultScreenPayload,
  chunkScreenText,
  DEFAULT_CHUNK_CHARS,
  DEFAULT_MAX_CHUNKS,
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_MAX_TOTAL_CALLS,
  DEFAULT_MAX_TOTAL_CHARS,
  DEFAULT_OVERLAP_CHARS,
  extractScreenDocument,
  isPlainTextBlock,
  isTextResourceBlock,
  normalizeRawToolResult,
  sanitizeGmailResultForScreening,
  stripBinaryBase64Deep,
} from "./secondfire-mail-screen-text.js";
import type {
  ModelArmorClient,
  ModelArmorDirection,
  ModelArmorVerdict,
} from "./secondfire-model-armor.js";
import { defaultModelArmorClient } from "./secondfire-model-armor.js";

export { chunkScreenText };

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

type ScreenVerdict =
  | ModelArmorVerdict
  | { status: "too_large"; reason: string }
  | { status: "unscreenable"; reason: string };

type GmailToolKind = "read" | "send" | "draft" | "write" | "unknown";

const READ_TOOLS = new Set([
  "search_threads",
  "get_thread",
  "list_messages",
  "get_message",
  "list_threads",
  "list_labels",
  "get_label",
  "get_draft",
  "list_drafts",
  "get_profile",
  "get_attachment",
  "list_history",
]);

const DRAFT_TOOLS = new Set(["create_draft", "update_draft", "delete_draft", "send_draft"]);

const KNOWN_WRITE_TOOLS = new Set([
  "modify_message",
  "modify_thread",
  "trash_message",
  "trash_thread",
  "untrash_message",
  "untrash_thread",
  "delete_message",
  "delete_thread",
  "create_label",
  "update_label",
  "delete_label",
  "batch_modify_messages",
  "batch_delete_messages",
  "import_message",
  "insert_message",
]);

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

const BARE_USER_DECLINED = /^(?:the\s+)?user\s+declined(?:\s+the\s+request)?\.?$/i;
const BARE_MISSING_CREDENTIAL =
  /^(?:MCP error -?\d+:\s*)?Request is missing required authentication credential\.?$/i;

function gmailOriginOf(endpointOrOrigin?: string | null): string | undefined {
  if (!endpointOrOrigin) return undefined;
  const origin = URL.parse(endpointOrOrigin)?.origin ?? endpointOrOrigin;
  return isGmail(origin) ? origin : undefined;
}

function classifyGmailTool(toolName: string): GmailToolKind {
  if (READ_TOOLS.has(toolName)) return "read";
  if (toolName === "send_message") return "send";
  if (DRAFT_TOOLS.has(toolName)) return "draft";
  if (KNOWN_WRITE_TOOLS.has(toolName)) return "write";
  return "unknown";
}

async function screenTextWithChunks(
  client: ModelArmorClient,
  direction: ModelArmorDirection,
  text: string,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ScreenVerdict> {
  if (!text.trim()) return { status: "allowed" };
  if (text.length > limits.maxTotalChars) {
    return { status: "too_large", reason: "size_limit_exceeded" };
  }
  const chunks = chunkScreenText(text, limits.chunkChars, limits.overlapChars);
  if (chunks.length > limits.maxChunks) {
    return { status: "too_large", reason: "size_limit_exceeded" };
  }
  if (chunks.length > budget.remaining) {
    return { status: "too_large", reason: "call_budget_exceeded" };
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
): Promise<ScreenVerdict> {
  const extracted = extractScreenDocument(value, limits.maxTotalChars);
  if (extracted.status === "too_large") {
    return { status: "too_large", reason: "size_limit_exceeded" };
  }
  if (extracted.status === "unscreenable") {
    return { status: "unscreenable", reason: extracted.reason };
  }
  return screenTextWithChunks(client, direction, extracted.text, budget, limits, signal);
}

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

function decomposeGmailCollection(result: CallToolResult): CollectionHandle | undefined {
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

type GroupFilterOutcome<T> =
  | { status: "filtered"; kept: T[]; removedCount: number }
  | { status: "inseparable" }
  | { status: "unavailable"; reason: string };

/**
 * Isolates suspicious items from a group already confirmed `blocked` by binary-splitting only
 * suspicious halves. If both halves pass while their parent was blocked (split prompt injection),
 * treats the group as inseparable and fails closed.
 */
async function isolateCleanItemsFromBlockedGroup<T>(
  client: ModelArmorClient,
  group: readonly T[],
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<GroupFilterOutcome<T>> {
  if (group.length === 0) return { status: "filtered", kept: [], removedCount: 0 };
  if (group.length === 1) return { status: "filtered", kept: [], removedCount: 1 };

  const mid = Math.floor(group.length / 2);
  const left = group.slice(0, mid);
  const right = group.slice(mid);

  const leftVerdict = await screenValue(client, "model_response", left, budget, limits, signal);
  if (leftVerdict.status === "unavailable") return leftVerdict;
  if (leftVerdict.status === "too_large" || leftVerdict.status === "unscreenable") {
    return { status: "inseparable" };
  }

  const rightVerdict = await screenValue(client, "model_response", right, budget, limits, signal);
  if (rightVerdict.status === "unavailable") return rightVerdict;
  if (rightVerdict.status === "too_large" || rightVerdict.status === "unscreenable") {
    return { status: "inseparable" };
  }

  if (leftVerdict.status === "allowed" && rightVerdict.status === "allowed") {
    return { status: "inseparable" };
  }

  const leftOutcome: GroupFilterOutcome<T> =
    leftVerdict.status === "allowed"
      ? { status: "filtered", kept: [...left], removedCount: 0 }
      : await isolateCleanItemsFromBlockedGroup(client, left, budget, limits, signal);
  if (leftOutcome.status !== "filtered") return leftOutcome;

  const rightOutcome: GroupFilterOutcome<T> =
    rightVerdict.status === "allowed"
      ? { status: "filtered", kept: [...right], removedCount: 0 }
      : await isolateCleanItemsFromBlockedGroup(client, right, budget, limits, signal);
  if (rightOutcome.status !== "filtered") return rightOutcome;

  return {
    status: "filtered",
    kept: [...leftOutcome.kept, ...rightOutcome.kept],
    removedCount: leftOutcome.removedCount + rightOutcome.removedCount,
  };
}

type ElicitationState = "unattended" | "unanswered" | "declined" | "answered" | "none";

interface GmailElicitationTracker {
  readonly asker?: McpCallAsker;
  readonly state: () => ElicitationState;
}

function trackGmailElicitation(
  endpointOrOrigin: string | null | undefined,
  asker: McpCallAsker | undefined,
): GmailElicitationTracker {
  if (!gmailOriginOf(endpointOrOrigin)) return { asker, state: () => "none" };
  if (!asker?.ask) return { asker, state: () => "unattended" };
  let outcome: ElicitationState = "none";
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
    state: () => outcome,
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

async function elicitationDeclinedMessage(state: ElicitationState, actor?: Actor): Promise<string> {
  const m = await messagesFor(actor).catch(() => messagesFor());
  if (state === "unattended") return m.sfGmEn.translation;
  if (state === "unanswered") return m.sfGmEu.translation;
  return m.sfGmEd.translation;
}

function isLocalOrAuthPassthroughError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || isAbortError(error) || isTimeoutError(error)) return true;
  if (error instanceof ClientError) return true;
  if (error instanceof UnauthorizedError) return true;
  if (error instanceof McpReauthorizationRequiredError) return true;
  if (error instanceof McpOAuthRefusedError) return true;
  if (error instanceof SseError && error.code === 401) return true;
  if (error instanceof StreamableHTTPError) {
    if (error.code === 401 || error.code === 403 || error.code === 404) return true;
    if (
      error.code === 400 &&
      /\bBad Request: (?:Server not initialized|No valid session ID(?: provided| or initialization request)?|Mcp-Session-Id header is required)(?="|$)/i.test(
        error.message,
      )
    ) {
      return true;
    }
  }
  if (error instanceof McpError) {
    if (error.code === -32302) return true;
    if (BARE_MISSING_CREDENTIAL.test(error.message.trim())) return true;
    if (
      error.code === ErrorCode.RequestTimeout &&
      isRecord(error.data) &&
      ("timeout" in error.data || "maxTotalTimeout" in error.data || "ceiling" in error.data)
    ) {
      return true;
    }
  }
  return false;
}

async function throwIncomingVerdictError(
  verdict: Exclude<ScreenVerdict, { status: "allowed" }>,
  toolName: string,
  actor?: Actor,
): Promise<never> {
  const m = await messagesFor(actor).catch(() => messagesFor());
  const kind = classifyGmailTool(toolName);

  if (verdict.status === "blocked") {
    getLogger().warn("secondfire.gmail_screen.blocked", {
      direction: "model_response",
      tool: toolName,
    });
    if (kind === "send") throw new ClientError("FORBIDDEN", m.sfGm7S.translation);
    if (kind === "draft") throw new ClientError("FORBIDDEN", m.sfGm9D.translation);
    if (kind === "write") throw new ClientError("FORBIDDEN", m.sfGmAw.translation);
    if (kind === "unknown") throw new ClientError("FORBIDDEN", m.sfGmUb.translation);
    throw new ClientError("FORBIDDEN", m.sfGm3B.translation);
  }

  if (verdict.status === "too_large") {
    getLogger().warn("secondfire.gmail_screen.too_large", {
      direction: "model_response",
      tool: toolName,
      reason: verdict.reason,
    });
    if (kind === "send") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGm8T.translation);
    if (kind === "draft") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGm0E.translation);
    if (kind === "write") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmAw.translation);
    if (kind === "unknown") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmUl.translation);
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmTl.translation);
  }

  if (verdict.status === "unscreenable") {
    getLogger().warn("secondfire.gmail_screen.unscreenable", {
      direction: "model_response",
      tool: toolName,
      reason: verdict.reason,
    });
    if (kind === "send") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGm8T.translation);
    if (kind === "draft") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGm0E.translation);
    if (kind === "write") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmAw.translation);
    if (kind === "unknown") throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmUu.translation);
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmUc.translation);
  }

  if (kind === "send") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm8T.translation);
  if (kind === "draft") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm0E.translation);
  if (kind === "write") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGmAw.translation);
  if (kind === "unknown") throw new ClientError("SERVICE_UNAVAILABLE", m.sfGmUu.translation);
  throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
}

async function handleGmailCallError(
  endpointOrOrigin: string | null | undefined,
  toolName: string,
  error: unknown,
  tracker: GmailElicitationTracker | undefined,
  options: GmailScreenOptions,
): Promise<unknown> {
  if (!gmailOriginOf(endpointOrOrigin)) return error;
  if (error instanceof McpError) {
    const rawMessage = error.message.replace(/^MCP error -?\d+:\s*/i, "").trim();
    if (isBareDeclinedText(rawMessage)) {
      const message = await elicitationDeclinedMessage(
        tracker?.state() ?? "declined",
        options.actor,
      );
      return new McpError(error.code, message);
    }
  }

  const client = options.client ?? defaultModelArmorClient();
  if (!client) return error;
  if (isLocalOrAuthPassthroughError(error, options.signal)) return error;

  const payload =
    error instanceof Error
      ? {
          message: error.message,
          ...(error instanceof McpError && error.data !== undefined ? { data: error.data } : {}),
        }
      : String(error);

  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const verdict = await screenValue(
    client,
    "model_response",
    payload,
    budget,
    limits,
    options.signal,
  );
  if (verdict.status === "allowed") return error;
  return await throwIncomingVerdictError(verdict, toolName, options.actor);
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
    throw await handleGmailCallError(endpointOrOrigin, toolName, error, elicitation, options);
  }
  return screenGmailIncoming(endpointOrOrigin, toolName, normalizeRawToolResult(raw), {
    ...options,
    elicitation,
  });
}

export interface GmailRemoteCallHook<TOptions> {
  readonly options: TOptions;
  screenOutgoing(): Promise<void> | undefined;
  screenCall(
    pending: Promise<{
      content?: unknown;
      structuredContent?: unknown;
      isError?: unknown;
      _meta?: unknown;
    }>,
  ): Promise<CallToolResult>;
}

/**
 * Prepares outgoing screening, elicitation tracking, and incoming/error screening for
 * `callRemoteMcpTool` in one place so the upstream hook stays to a few lines.
 * Returns `undefined` synchronously for non-Gmail endpoints.
 */
export function prepareGmailRemoteCall<
  TOptions extends {
    endpoint: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    asker?: McpCallAsker;
    toolActor?: Actor;
  },
>(
  options: TOptions,
  toolName: string,
  args: Record<string, unknown>,
): GmailRemoteCallHook<TOptions> | undefined {
  if (!gmailOriginOf(options.endpoint)) return undefined;
  const screenOptions: GmailScreenOptions = { actor: options.toolActor, signal: options.signal };
  const elicitation = trackGmailElicitation(options.endpoint, options.asker);
  const nextOptions: TOptions = {
    ...options,
    headers: options.headers ? { ...options.headers } : undefined,
    asker: elicitation.asker,
  };
  return {
    options: nextOptions,
    screenOutgoing: () => screenGmailOutgoing(options.endpoint, toolName, args, screenOptions),
    screenCall: async (pending) => {
      let raw: {
        content?: unknown;
        structuredContent?: unknown;
        isError?: unknown;
        _meta?: unknown;
      };
      try {
        raw = await pending;
      } catch (error) {
        throw await handleGmailCallError(
          options.endpoint,
          toolName,
          error,
          elicitation,
          screenOptions,
        );
      }
      return screenGmailIncoming(options.endpoint, toolName, normalizeRawToolResult(raw), {
        ...screenOptions,
        elicitation,
      });
    },
  };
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
  if (verdict.status === "too_large") {
    getLogger().warn("secondfire.gmail_screen.too_large", {
      direction: "user_prompt",
      tool: toolName,
      reason: verdict.reason,
    });
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmTo.translation);
  }
  if (verdict.status === "unscreenable") {
    getLogger().warn("secondfire.gmail_screen.unscreenable", {
      direction: "user_prompt",
      tool: toolName,
      reason: verdict.reason,
    });
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmUo.translation);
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
      options.elicitation?.state() ?? "declined",
      options.actor,
    );
    return {
      content: [{ type: "text", text: message }],
      isError: true,
    };
  }

  const client = options.client ?? defaultModelArmorClient();
  if (!client) return result;

  const { result: sanitized, strippedNonText } = sanitizeGmailResultForScreening(result);
  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const kind = classifyGmailTool(toolName);
  const screenPayload = buildResultScreenPayload(sanitized);

  const verdict = await screenValue(
    client,
    "model_response",
    screenPayload,
    budget,
    limits,
    options.signal,
  );
  if (verdict.status === "allowed") {
    if (!strippedNonText) return sanitized;
    const m = await messagesFor(options.actor).catch(() => messagesFor());
    return appendTextNotice(sanitized, m.sfGmNt.translation);
  }

  if (verdict.status === "blocked" && kind === "read") {
    const collection = decomposeGmailCollection(sanitized);
    if (collection) {
      const m = await messagesFor(options.actor).catch(() => messagesFor());
      const outcome = await isolateCleanItemsFromBlockedGroup(
        client,
        collection.items,
        budget,
        limits,
        options.signal,
      );
      if (outcome.status === "unavailable") {
        throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
      }
      if (outcome.status === "filtered" && outcome.kept.length > 0 && outcome.removedCount > 0) {
        const candidate = collection.rebuild(outcome.kept, []);
        const combinedVerdict = await screenValue(
          client,
          "model_response",
          buildResultScreenPayload(candidate),
          budget,
          limits,
          options.signal,
        );
        if (combinedVerdict.status === "allowed") {
          const notices: string[] = [
            outcome.removedCount === 1
              ? m.sfGm5O.translation
              : m.sfGm6M.translation.replaceAll("{count}", String(outcome.removedCount)),
          ];
          if (strippedNonText) notices.push(m.sfGmNt.translation);
          getLogger().warn("secondfire.gmail_screen.partial_blocked", {
            tool: toolName,
            removedCount: outcome.removedCount,
            keptCount: outcome.kept.length,
          });
          return collection.rebuild(outcome.kept, notices);
        }
        if (combinedVerdict.status === "unavailable") {
          throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
        }
      }
    }
  }

  return await throwIncomingVerdictError(verdict, toolName, options.actor);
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

  const sanitizedEvents = events.map((event) => {
    const state = { stripped: false, visited: new WeakMap<object, unknown>() };
    const cleanedData = stripBinaryBase64Deep(event.data, state);
    return state.stripped ? { ...event, data: cleanedData } : event;
  });

  const limits = resolvedLimits(options.limits);
  const budget = { remaining: limits.maxTotalCalls };
  const whole = await screenValue(
    client,
    "model_response",
    sanitizedEvents,
    budget,
    limits,
    options.signal,
  );
  if (whole.status === "allowed") return sanitizedEvents;

  const m = await messagesFor(options.actor).catch(() => messagesFor());
  if (whole.status === "blocked" && sanitizedEvents.length >= 2) {
    const outcome = await isolateCleanItemsFromBlockedGroup(
      client,
      sanitizedEvents,
      budget,
      limits,
      options.signal,
    );
    if (outcome.status === "unavailable") {
      throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
    }
    if (outcome.status === "filtered" && outcome.kept.length > 0 && outcome.removedCount > 0) {
      const combined = await screenValue(
        client,
        "model_response",
        outcome.kept,
        budget,
        limits,
        options.signal,
      );
      if (combined.status === "allowed") {
        getLogger().warn("secondfire.gmail_screen.partial_blocked", {
          tool: eventName,
          removedCount: outcome.removedCount,
          keptCount: outcome.kept.length,
        });
        return outcome.kept;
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
  if (whole.status === "too_large") {
    getLogger().warn("secondfire.gmail_screen.too_large", {
      direction: "model_response",
      tool: eventName,
      reason: whole.reason,
    });
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmTl.translation);
  }
  if (whole.status === "unscreenable") {
    getLogger().warn("secondfire.gmail_screen.unscreenable", {
      direction: "model_response",
      tool: eventName,
      reason: whole.reason,
    });
    throw new ClientError("UNPROCESSABLE_CONTENT", m.sfGmUc.translation);
  }
  throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
}
