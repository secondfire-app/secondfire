import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { SseError } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { ClientError, isAbortError, isRecord, isTimeoutError } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import { combineSignals } from "../integrations/connector-safety.js";
import type { McpCallAsker } from "./mcp-elicitation.js";
import { McpOAuthRefusedError, McpReauthorizationRequiredError } from "./oauth/mcp-oauth-errors.js";
import { isGmail, messagesFor } from "./secondfire-gmail.js";
import { stripHiddenHtmlDeep, stripHiddenHtmlFromResult } from "./secondfire-mail-screen-html.js";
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
  decomposeGmailCollection,
  extractScreenDocument,
  isPlainTextBlock,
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

const DEFAULT_MAX_TOTAL_DURATION_MS = 90_000;

interface GmailScreenLimits {
  chunkChars?: number;
  overlapChars?: number;
  maxTotalChars?: number;
  maxChunks?: number;
  maxConcurrency?: number;
  maxTotalCalls?: number;
  maxTotalDurationMs?: number;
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

const READ_TOOLS = new Set(
  "search_threads get_thread list_messages get_message list_threads list_labels get_label get_draft list_drafts get_profile get_attachment list_history".split(
    " ",
  ),
);

const DRAFT_TOOLS = new Set(["create_draft", "update_draft", "delete_draft", "send_draft"]);

const KNOWN_WRITE_TOOLS = new Set(
  "modify_message modify_thread trash_message trash_thread untrash_message untrash_thread delete_message delete_thread create_label update_label delete_label batch_modify_messages batch_delete_messages import_message insert_message".split(
    " ",
  ),
);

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

const LARGE_CHUNK_CONCURRENCY_THRESHOLD = 16_000;
const LARGE_CHUNK_MAX_CONCURRENCY = 2;
const LARGE_CHUNK_SKIP_RETRY_THRESHOLD = 10_000;

async function screenTextWithChunks(
  client: ModelArmorClient,
  direction: ModelArmorDirection,
  text: string,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ScreenVerdict> {
  if (!text.trim()) return { status: "allowed" };
  if (signal?.aborted) return { status: "unavailable", reason: "timeout" };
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

  const callClient = (chunk: string, reqSignal?: AbortSignal) =>
    direction === "user_prompt"
      ? client.sanitizeUserPrompt(chunk, reqSignal)
      : client.sanitizeModelResponse(chunk, reqSignal);

  const minLargeChunkChars = Math.min(
    LARGE_CHUNK_SKIP_RETRY_THRESHOLD,
    Math.max(200, Math.floor(limits.chunkChars / 2)),
  );
  const hasLargeMultiChunk =
    chunks.length > 1 && chunks.some((c) => c.length >= LARGE_CHUNK_CONCURRENCY_THRESHOLD);
  const effectiveConcurrency = hasLargeMultiChunk
    ? Math.min(limits.maxConcurrency, LARGE_CHUNK_MAX_CONCURRENCY)
    : limits.maxConcurrency;

  const abort = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
  let nextIndex = 0;
  let blocked = false;
  let hardUnavailable: { status: "unavailable"; reason: string } | undefined;
  const skippedLargeChunks: string[] = [];

  const worker = async () => {
    for (;;) {
      if (blocked || hardUnavailable || combinedSignal.aborted) return;
      const index = nextIndex;
      if (index >= chunks.length) return;
      nextIndex += 1;
      const chunk = chunks[index]!;
      const verdict = await callClient(chunk, combinedSignal);
      if (verdict.status === "blocked") {
        blocked = true;
        abort.abort();
        return;
      }
      if (verdict.status === "unavailable") {
        if (verdict.reason === "execution_skipped" && chunk.length >= minLargeChunkChars) {
          // Do not abort sibling chunks: let them finish, then retry this chunk alone.
          skippedLargeChunks.push(chunk);
          continue;
        }
        hardUnavailable ??= verdict;
        abort.abort();
        return;
      }
    }
  };

  const concurrency = Math.max(1, Math.min(effectiveConcurrency, chunks.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (blocked) return { status: "blocked" };
  if (hardUnavailable) return hardUnavailable;
  if (signal?.aborted) return { status: "unavailable", reason: "timeout" };

  // Retry skipped large chunks sequentially (alone, using caller/deadline signal — never the internal abort).
  let totalChunksCount = chunks.length;
  for (const chunk of skippedLargeChunks) {
    if (signal?.aborted) return { status: "unavailable", reason: "timeout" };
    if (budget.remaining < 1) {
      return { status: "unavailable", reason: "execution_skipped" };
    }
    budget.remaining -= 1;
    const soloVerdict = await callClient(chunk, signal);
    if (soloVerdict.status === "allowed") continue;
    if (soloVerdict.status === "blocked") return { status: "blocked" };
    if (soloVerdict.reason !== "execution_skipped") return soloVerdict;

    // Still EXECUTION_SKIPPED solo -> split into two overlapping halves within existing caps.
    if (totalChunksCount + 1 > limits.maxChunks || budget.remaining < 2) {
      return { status: "unavailable", reason: "execution_skipped" };
    }
    const mid = Math.floor(chunk.length / 2);
    const halfOverlap = Math.min(Math.floor(limits.overlapChars / 2), Math.floor(mid / 2));
    const leftHalf = chunk.slice(0, Math.min(chunk.length, mid + halfOverlap));
    const rightHalf = chunk.slice(Math.max(0, mid - halfOverlap));
    if (leftHalf.length >= chunk.length || rightHalf.length >= chunk.length) {
      return { status: "unavailable", reason: "execution_skipped" };
    }
    totalChunksCount += 1;
    budget.remaining -= 2;

    for (const half of [leftHalf, rightHalf]) {
      const halfVerdict = await callClient(half, signal);
      if (halfVerdict.status === "blocked") return { status: "blocked" };
      if (halfVerdict.status === "unavailable") return halfVerdict;
    }
  }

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
    maxTotalDurationMs: limits?.maxTotalDurationMs ?? DEFAULT_MAX_TOTAL_DURATION_MS,
  };
}

function screeningDeadlineSignal(
  callerSignal: AbortSignal | undefined,
  limits: Required<GmailScreenLimits>,
): AbortSignal {
  return combineSignals(callerSignal, AbortSignal.timeout(limits.maxTotalDurationMs));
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

async function screenValueWithSeparateHidden(
  client: ModelArmorClient,
  visiblePayload: unknown,
  hiddenTexts: readonly string[],
  attributeLimitExceeded: boolean,
  sizeLimitExceeded: boolean,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ScreenVerdict> {
  if (signal?.aborted) {
    return { status: "unavailable", reason: "timeout" };
  }
  if (sizeLimitExceeded) {
    return { status: "too_large", reason: "size_limit_exceeded" };
  }
  if (attributeLimitExceeded) {
    return { status: "unscreenable", reason: "attribute_limit_exceeded" };
  }
  const visibleVerdict = await screenValue(
    client,
    "model_response",
    visiblePayload,
    budget,
    limits,
    signal,
  );
  if (visibleVerdict.status !== "allowed") return visibleVerdict;
  if (hiddenTexts.length === 0) return { status: "allowed" };
  return screenValue(client, "model_response", hiddenTexts, budget, limits, signal);
}

async function screenGroupWithHiddenHtml(
  client: ModelArmorClient,
  group: readonly unknown[],
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<ScreenVerdict> {
  const {
    value: visibleGroup,
    hiddenTexts,
    attributeLimitExceeded,
    sizeLimitExceeded,
  } = stripHiddenHtmlDeep(group, limits.maxTotalChars);
  return screenValueWithSeparateHidden(
    client,
    visibleGroup,
    hiddenTexts,
    attributeLimitExceeded,
    sizeLimitExceeded,
    budget,
    limits,
    signal,
  );
}

type RemovableProblemStatus = "blocked" | "too_large" | "unscreenable";

type GroupFilterOutcome<T> =
  | { status: "filtered"; kept: T[]; suspiciousRemoved: number; unscreenableRemoved: number }
  | { status: "inseparable" }
  | { status: "unavailable"; reason: string };

/**
 * Isolates bad items from a group already confirmed `blocked`, `too_large`, or `unscreenable`
 * by binary-splitting only bad halves. If both halves pass while their parent failed (e.g. split
 * prompt injection or combined size overflow), treats the group as inseparable and fails closed.
 */
async function isolateCleanItemsFromProblemGroup<T>(
  client: ModelArmorClient,
  group: readonly T[],
  problemStatus: RemovableProblemStatus,
  budget: { remaining: number },
  limits: Required<GmailScreenLimits>,
  signal?: AbortSignal,
): Promise<GroupFilterOutcome<T>> {
  if (group.length === 0) {
    return { status: "filtered", kept: [], suspiciousRemoved: 0, unscreenableRemoved: 0 };
  }
  if (group.length === 1) {
    return {
      status: "filtered",
      kept: [],
      suspiciousRemoved: problemStatus === "blocked" ? 1 : 0,
      unscreenableRemoved: problemStatus === "blocked" ? 0 : 1,
    };
  }

  const mid = Math.floor(group.length / 2);
  const left = group.slice(0, mid);
  const right = group.slice(mid);

  const leftVerdict = await screenGroupWithHiddenHtml(client, left, budget, limits, signal);
  if (leftVerdict.status === "unavailable") return leftVerdict;
  if (leftVerdict.status === "too_large" && leftVerdict.reason === "call_budget_exceeded") {
    return { status: "inseparable" };
  }

  const rightVerdict = await screenGroupWithHiddenHtml(client, right, budget, limits, signal);
  if (rightVerdict.status === "unavailable") return rightVerdict;
  if (rightVerdict.status === "too_large" && rightVerdict.reason === "call_budget_exceeded") {
    return { status: "inseparable" };
  }

  if (leftVerdict.status === "allowed" && rightVerdict.status === "allowed") {
    return { status: "inseparable" };
  }

  const leftOutcome: GroupFilterOutcome<T> =
    leftVerdict.status === "allowed"
      ? { status: "filtered", kept: [...left], suspiciousRemoved: 0, unscreenableRemoved: 0 }
      : await isolateCleanItemsFromProblemGroup(
          client,
          left,
          leftVerdict.status,
          budget,
          limits,
          signal,
        );
  if (leftOutcome.status !== "filtered") return leftOutcome;

  const rightOutcome: GroupFilterOutcome<T> =
    rightVerdict.status === "allowed"
      ? { status: "filtered", kept: [...right], suspiciousRemoved: 0, unscreenableRemoved: 0 }
      : await isolateCleanItemsFromProblemGroup(
          client,
          right,
          rightVerdict.status,
          budget,
          limits,
          signal,
        );
  if (rightOutcome.status !== "filtered") return rightOutcome;

  return {
    status: "filtered",
    kept: [...leftOutcome.kept, ...rightOutcome.kept],
    suspiciousRemoved: leftOutcome.suspiciousRemoved + rightOutcome.suspiciousRemoved,
    unscreenableRemoved: leftOutcome.unscreenableRemoved + rightOutcome.unscreenableRemoved,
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
  const deadlineSignal = screeningDeadlineSignal(options.signal, limits);
  const budget = { remaining: limits.maxTotalCalls };
  const verdict = await screenValue(
    client,
    "model_response",
    payload,
    budget,
    limits,
    deadlineSignal,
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
  const deadlineSignal = screeningDeadlineSignal(options.signal, limits);
  const budget = { remaining: limits.maxTotalCalls };
  const verdict = await screenValue(client, "user_prompt", args, budget, limits, deadlineSignal);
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

  const limits = resolvedLimits(options.limits);
  const deadlineSignal = screeningDeadlineSignal(options.signal, limits);
  const { result: nonTextCleaned, strippedNonText } = sanitizeGmailResultForScreening(result);
  const {
    result: sanitized,
    hiddenTexts,
    attributeLimitExceeded,
    sizeLimitExceeded,
  } = stripHiddenHtmlFromResult(nonTextCleaned, limits.maxTotalChars);
  const budget = { remaining: limits.maxTotalCalls };
  const kind = classifyGmailTool(toolName);
  const screenPayload = sizeLimitExceeded ? [] : buildResultScreenPayload(sanitized);

  const verdict = await screenValueWithSeparateHidden(
    client,
    screenPayload,
    hiddenTexts,
    attributeLimitExceeded,
    sizeLimitExceeded,
    budget,
    limits,
    deadlineSignal,
  );
  if (verdict.status === "allowed") {
    if (!strippedNonText) return sanitized;
    const m = await messagesFor(options.actor).catch(() => messagesFor());
    return appendTextNotice(sanitized, m.sfGmNt.translation);
  }

  const canPartiallyRemove =
    kind === "read" &&
    (verdict.status === "blocked" ||
      verdict.status === "unscreenable" ||
      (verdict.status === "too_large" && verdict.reason !== "call_budget_exceeded"));

  if (canPartiallyRemove) {
    // Decompose pre-hidden-strip result so binary-search isolation sees each item's hidden HTML.
    const collection = decomposeGmailCollection(nonTextCleaned);
    if (collection) {
      const m = await messagesFor(options.actor).catch(() => messagesFor());
      const outcome = await isolateCleanItemsFromProblemGroup(
        client,
        collection.items,
        verdict.status,
        budget,
        limits,
        deadlineSignal,
      );
      if (outcome.status === "unavailable") {
        throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
      }
      const totalRemoved =
        outcome.status === "filtered" ? outcome.suspiciousRemoved + outcome.unscreenableRemoved : 0;
      if (outcome.status === "filtered" && outcome.kept.length > 0 && totalRemoved > 0) {
        const {
          value: visibleKept,
          hiddenTexts: keptHiddenTexts,
          attributeLimitExceeded: keptAttrExceeded,
          sizeLimitExceeded: keptSizeExceeded,
        } = stripHiddenHtmlDeep(outcome.kept, limits.maxTotalChars);
        const candidate = collection.rebuild(visibleKept, []);
        const combinedVerdict = await screenValueWithSeparateHidden(
          client,
          keptSizeExceeded ? [] : buildResultScreenPayload(candidate),
          keptHiddenTexts,
          keptAttrExceeded,
          keptSizeExceeded,
          budget,
          limits,
          deadlineSignal,
        );
        if (combinedVerdict.status === "allowed") {
          const notices: string[] = [];
          if (outcome.suspiciousRemoved > 0) {
            notices.push(
              outcome.suspiciousRemoved === 1
                ? m.sfGm5O.translation
                : m.sfGm6M.translation.replaceAll("{count}", String(outcome.suspiciousRemoved)),
            );
          }
          if (outcome.unscreenableRemoved > 0) {
            notices.push(
              outcome.unscreenableRemoved === 1
                ? m.sfGm7O.translation
                : m.sfGm8M.translation.replaceAll("{count}", String(outcome.unscreenableRemoved)),
            );
          }
          if (strippedNonText) notices.push(m.sfGmNt.translation);
          getLogger().warn("secondfire.gmail_screen.partial_blocked", {
            tool: toolName,
            removedCount: totalRemoved,
            keptCount: visibleKept.length,
          });
          return collection.rebuild(visibleKept, notices);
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

  const limits = resolvedLimits(options.limits);
  const deadlineSignal = screeningDeadlineSignal(options.signal, limits);
  const sanitizedEvents = events.map((event) => {
    const state = { stripped: false, visited: new WeakMap<object, unknown>() };
    const cleanedData = stripBinaryBase64Deep(event.data, state);
    return state.stripped ? { ...event, data: cleanedData } : event;
  });

  const {
    value: visibleEvents,
    hiddenTexts: eventHiddenTexts,
    attributeLimitExceeded: eventAttrExceeded,
    sizeLimitExceeded: eventSizeExceeded,
  } = stripHiddenHtmlDeep(sanitizedEvents, limits.maxTotalChars);

  const budget = { remaining: limits.maxTotalCalls };
  const whole = await screenValueWithSeparateHidden(
    client,
    visibleEvents,
    eventHiddenTexts,
    eventAttrExceeded,
    eventSizeExceeded,
    budget,
    limits,
    deadlineSignal,
  );
  if (whole.status === "allowed") return visibleEvents;

  const m = await messagesFor(options.actor).catch(() => messagesFor());
  const canFilterEvents =
    sanitizedEvents.length >= 2 &&
    (whole.status === "blocked" ||
      whole.status === "unscreenable" ||
      (whole.status === "too_large" && whole.reason !== "call_budget_exceeded"));
  if (canFilterEvents) {
    const outcome = await isolateCleanItemsFromProblemGroup(
      client,
      sanitizedEvents,
      whole.status,
      budget,
      limits,
      deadlineSignal,
    );
    if (outcome.status === "unavailable") {
      throw new ClientError("SERVICE_UNAVAILABLE", m.sfGm4U.translation);
    }
    const totalRemoved =
      outcome.status === "filtered" ? outcome.suspiciousRemoved + outcome.unscreenableRemoved : 0;
    if (outcome.status === "filtered" && outcome.kept.length > 0 && totalRemoved > 0) {
      const {
        value: visibleKept,
        hiddenTexts: keptHiddenTexts,
        attributeLimitExceeded: keptAttrExceeded,
        sizeLimitExceeded: keptSizeExceeded,
      } = stripHiddenHtmlDeep(outcome.kept, limits.maxTotalChars);
      const combined = await screenValueWithSeparateHidden(
        client,
        visibleKept,
        keptHiddenTexts,
        keptAttrExceeded,
        keptSizeExceeded,
        budget,
        limits,
        deadlineSignal,
      );
      if (combined.status === "allowed") {
        getLogger().warn("secondfire.gmail_screen.partial_blocked", {
          tool: eventName,
          removedCount: totalRemoved,
          keptCount: visibleKept.length,
        });
        return visibleKept;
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
