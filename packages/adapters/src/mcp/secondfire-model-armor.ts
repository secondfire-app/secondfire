import type { KeyObject } from "node:crypto";
import { createPrivateKey, createSign } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import {
  cancelResponseBody,
  isAbortError,
  isRecord,
  isTimeoutError,
  readBoundedJsonResponse,
  withAbort,
} from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import { combineSignals } from "../integrations/connector-safety.js";

const TEMPLATE_ENV = "SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE";
const CREDENTIALS_FILE_ENV = "SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
const TOKEN_LIFETIME_SECONDS = 3_600;
const TOKEN_REFRESH_MARGIN_MS = 120_000;

const TEMPLATE_PATTERN =
  /^projects\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\/locations\/([a-z]{2,10}(?:-[a-z0-9]{1,20})*)\/templates\/([A-Za-z0-9][A-Za-z0-9_-]{0,62})$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ModelArmorDirection = "user_prompt" | "model_response";

export type ModelArmorVerdict =
  | { status: "allowed" }
  | { status: "blocked" }
  | { status: "unavailable"; reason: string };

interface ModelArmorConfig {
  readonly template: string;
  readonly location: string;
  readonly endpointBase: string;
  readonly credentialsFile: string;
  readonly clientEmail: string;
  readonly privateKey: KeyObject;
  readonly privateKeyId?: string;
}

export interface ModelArmorClient {
  sanitizeUserPrompt(text: string, signal?: AbortSignal): Promise<ModelArmorVerdict>;
  sanitizeModelResponse(text: string, signal?: AbortSignal): Promise<ModelArmorVerdict>;
}

interface ModelArmorClientOptions {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  now?: () => number;
}

export function parseModelArmorTemplate(raw: string): {
  template: string;
  location: string;
  endpointBase: string;
} {
  const trimmed = raw.trim();
  const match = TEMPLATE_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      `${TEMPLATE_ENV} must be a regional Model Armor template resource name (projects/<project>/locations/<location>/templates/<template>)`,
    );
  }
  const location = match[2]!;
  const expectedHost = `modelarmor.${location}.rep.googleapis.com`;
  const url = new URL(`https://${expectedHost}/v1/${trimmed}`);
  if (
    url.protocol !== "https:" ||
    url.hostname !== expectedHost ||
    !url.hostname.endsWith(".rep.googleapis.com") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${TEMPLATE_ENV} could not produce a valid regional Model Armor endpoint`);
  }
  return { template: trimmed, location, endpointBase: url.href };
}

function loadServiceAccountCredentials(filePath: string): {
  clientEmail: string;
  privateKey: KeyObject;
  privateKeyId?: string;
} {
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "EACCES") {
      throw new Error(
        `${CREDENTIALS_FILE_ENV} could not be read due to file permissions (ensure the runtime user, UID 1000 in containers, can read the mounted file)`,
      );
    }
    throw new Error(`${CREDENTIALS_FILE_ENV} could not be read`);
  }
  if (!stats.isFile()) {
    throw new Error(`${CREDENTIALS_FILE_ENV} must point to a regular file`);
  }
  if (process.platform !== "win32" && (stats.mode & 0o007) !== 0) {
    throw new Error(
      `${CREDENTIALS_FILE_ENV} must not be accessible to other users (restrict permissions to 0400 or 0600 owned by the runtime user, UID 1000 in containers)`,
    );
  }
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "EACCES") {
      throw new Error(
        `${CREDENTIALS_FILE_ENV} could not be read due to file permissions (ensure the runtime user, UID 1000 in containers, can read the mounted file)`,
      );
    }
    throw new Error(`${CREDENTIALS_FILE_ENV} could not be read`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${CREDENTIALS_FILE_ENV} must contain valid JSON`);
  }
  if (!isRecord(parsed) || parsed.type !== "service_account") {
    throw new Error(`${CREDENTIALS_FILE_ENV} must contain a Google service account JSON key`);
  }
  const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
  if (!EMAIL_PATTERN.test(clientEmail)) {
    throw new Error(`${CREDENTIALS_FILE_ENV} is missing a valid client_email`);
  }
  const privateKeyPem = typeof parsed.private_key === "string" ? parsed.private_key : "";
  if (!privateKeyPem.trim()) {
    throw new Error(`${CREDENTIALS_FILE_ENV} is missing private_key`);
  }
  if (parsed.token_uri !== undefined && parsed.token_uri !== TOKEN_ENDPOINT) {
    throw new Error(`${CREDENTIALS_FILE_ENV} has an unsupported token_uri`);
  }
  let privateKeyId: string | undefined;
  if (parsed.private_key_id !== undefined) {
    if (typeof parsed.private_key_id !== "string" || !parsed.private_key_id.trim()) {
      throw new Error(`${CREDENTIALS_FILE_ENV} has an invalid private_key_id`);
    }
    privateKeyId = parsed.private_key_id.trim();
  }
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(privateKeyPem);
  } catch {
    throw new Error(`${CREDENTIALS_FILE_ENV} has an invalid private_key`);
  }
  if (privateKey.asymmetricKeyType !== "rsa") {
    throw new Error(`${CREDENTIALS_FILE_ENV} must use an RSA private_key`);
  }
  return { clientEmail, privateKey, privateKeyId };
}

export function gmailScreenConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): ModelArmorConfig | undefined {
  const templateRaw = env[TEMPLATE_ENV]?.trim() ?? "";
  const credentialsFile = env[CREDENTIALS_FILE_ENV]?.trim() ?? "";
  if (!templateRaw && !credentialsFile) return undefined;
  if (!templateRaw || !credentialsFile) {
    throw new Error(`Set ${TEMPLATE_ENV} and ${CREDENTIALS_FILE_ENV} together`);
  }
  const parsed = parseModelArmorTemplate(templateRaw);
  const credentials = loadServiceAccountCredentials(credentialsFile);
  return {
    ...parsed,
    credentialsFile,
    ...credentials,
  };
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function signServiceAccountJwt(config: ModelArmorConfig, nowMs: number): string {
  const nowSeconds = Math.floor(nowMs / 1000);
  const header = {
    alg: "RS256",
    typ: "JWT",
    ...(config.privateKeyId ? { kid: config.privateKeyId } : {}),
  };
  const payload = {
    iss: config.clientEmail,
    sub: config.clientEmail,
    aud: TOKEN_ENDPOINT,
    scope: CLOUD_PLATFORM_SCOPE,
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_LIFETIME_SECONDS,
  };
  const signingInput = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(config.privateKey);
  return `${signingInput}.${base64Url(signature)}`;
}

function collectFilterLeaves(value: unknown, out: Record<string, unknown>[], depth = 0): void {
  if (depth > 6 || !isRecord(value)) return;
  if ("executionState" in value || "matchState" in value) {
    out.push(value);
    return;
  }
  for (const child of Object.values(value)) {
    if (isRecord(child)) collectFilterLeaves(child, out, depth + 1);
  }
}

function classifySanitizationResponse(body: unknown): ModelArmorVerdict {
  if (!isRecord(body) || !isRecord(body.sanitizationResult)) {
    return { status: "unavailable", reason: "missing_sanitization_result" };
  }
  const result = body.sanitizationResult;
  const filterMatchState = result.filterMatchState;
  const invocationResult = result.invocationResult;
  const filterResults = result.filterResults;

  if (filterMatchState === "MATCH_FOUND") return { status: "blocked" };

  if (!isRecord(filterResults)) {
    return { status: "unavailable", reason: "missing_filter_results" };
  }

  const piEntry = filterResults.pi_and_jailbreak;
  const piResult = isRecord(piEntry) ? piEntry.piAndJailbreakFilterResult : undefined;
  if (!isRecord(piResult)) {
    return { status: "unavailable", reason: "missing_pi_filter" };
  }

  let unavailableReason: string | undefined;
  const inspectLeaf = (leaf: Record<string, unknown>): "blocked" | "ok" | "unavailable" => {
    if (leaf.matchState === "MATCH_FOUND") return "blocked";
    if (leaf.executionState === "EXECUTION_SKIPPED") {
      unavailableReason ??= "execution_skipped";
      return "unavailable";
    }
    if (leaf.executionState !== "EXECUTION_SUCCESS") {
      unavailableReason ??= "unrecognized_execution_state";
      return "unavailable";
    }
    if (leaf.matchState !== "NO_MATCH_FOUND") {
      unavailableReason ??= "unrecognized_match_state";
      return "unavailable";
    }
    return "ok";
  };

  if (inspectLeaf(piResult) === "blocked") return { status: "blocked" };

  for (const entry of Object.values(filterResults)) {
    const leaves: Record<string, unknown>[] = [];
    collectFilterLeaves(entry, leaves);
    if (leaves.length === 0) {
      unavailableReason ??= "unrecognized_filter_result";
      continue;
    }
    for (const leaf of leaves) {
      if (inspectLeaf(leaf) === "blocked") return { status: "blocked" };
    }
  }

  if (unavailableReason) return { status: "unavailable", reason: unavailableReason };
  if (invocationResult !== "SUCCESS") {
    return { status: "unavailable", reason: "invocation_incomplete" };
  }
  if (filterMatchState !== "NO_MATCH_FOUND") {
    return { status: "unavailable", reason: "unrecognized_match_state" };
  }
  return { status: "allowed" };
}

export function createModelArmorClient(
  config: ModelArmorConfig,
  options: ModelArmorClientOptions = {},
): ModelArmorClient {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = options.now ?? Date.now;

  let cachedToken: { value: string; expiresAt: number } | undefined;
  let pendingToken: Promise<string> | undefined;

  async function fetchAccessToken(): Promise<string> {
    const assertion = signServiceAccountJwt(config, now());
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await fetchImpl(TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: body.toString(),
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      cancelResponseBody(response);
      const reason =
        response.status === 401 || response.status === 403
          ? "auth_rejected"
          : response.status === 429
            ? "quota_exceeded"
            : "token_http_error";
      throw new TokenExchangeError(reason, response.status);
    }
    const payload = await readBoundedJsonResponse<unknown>(response, MAX_RESPONSE_BYTES, signal);
    if (
      !isRecord(payload) ||
      typeof payload.access_token !== "string" ||
      !payload.access_token.trim()
    ) {
      throw new TokenExchangeError("invalid_token_response", response.status);
    }
    const expiresInSeconds =
      typeof payload.expires_in === "number" &&
      Number.isFinite(payload.expires_in) &&
      payload.expires_in > 0
        ? payload.expires_in
        : TOKEN_LIFETIME_SECONDS;
    const ttlMs = Math.max(60_000, expiresInSeconds * 1000 - TOKEN_REFRESH_MARGIN_MS);
    cachedToken = { value: payload.access_token, expiresAt: now() + ttlMs };
    return cachedToken.value;
  }

  async function getAccessToken(signal?: AbortSignal): Promise<string> {
    if (cachedToken && now() < cachedToken.expiresAt) return cachedToken.value;
    if (!pendingToken) {
      pendingToken = fetchAccessToken().finally(() => {
        pendingToken = undefined;
      });
    }
    return signal ? withAbort(pendingToken, signal) : pendingToken;
  }

  async function sendSanitize(
    direction: ModelArmorDirection,
    endpoint: string,
    serialized: string,
    allowTokenRefresh: boolean,
    signal?: AbortSignal,
  ): Promise<ModelArmorVerdict> {
    const requestSignal = combineSignals(signal, AbortSignal.timeout(timeoutMs));
    let token: string;
    try {
      token = await getAccessToken(requestSignal);
    } catch (error) {
      const reason =
        error instanceof TokenExchangeError
          ? error.reason
          : isTimeoutOrAbort(error, signal)
            ? "timeout"
            : "token_network_error";
      getLogger().warn("secondfire.gmail_screen.unavailable", {
        direction,
        reason,
        ...(error instanceof TokenExchangeError ? { status: error.status } : {}),
      });
      return { status: "unavailable", reason };
    }

    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: serialized,
        redirect: "error",
        signal: requestSignal,
      });
    } catch (error) {
      const reason = isTimeoutOrAbort(error, signal) ? "timeout" : "network_error";
      getLogger().warn("secondfire.gmail_screen.unavailable", { direction, reason });
      return { status: "unavailable", reason };
    }

    if (response.status === 401 && allowTokenRefresh) {
      cancelResponseBody(response);
      cachedToken = undefined;
      return sendSanitize(direction, endpoint, serialized, false, signal);
    }

    if (!response.ok) {
      cancelResponseBody(response);
      const reason =
        response.status === 401 || response.status === 403
          ? "auth_rejected"
          : response.status === 429
            ? "quota_exceeded"
            : "http_error";
      getLogger().warn("secondfire.gmail_screen.unavailable", {
        direction,
        reason,
        status: response.status,
      });
      return { status: "unavailable", reason };
    }

    let body: unknown;
    try {
      body = await readBoundedJsonResponse<unknown>(response, MAX_RESPONSE_BYTES, requestSignal);
    } catch (error) {
      const reason = isTimeoutOrAbort(error, signal) ? "timeout" : "invalid_response";
      getLogger().warn("secondfire.gmail_screen.unavailable", { direction, reason });
      return { status: "unavailable", reason };
    }

    const verdict = classifySanitizationResponse(body);
    if (verdict.status === "unavailable") {
      getLogger().warn("secondfire.gmail_screen.unavailable", {
        direction,
        reason: verdict.reason,
      });
    }
    return verdict;
  }

  async function sanitize(
    direction: ModelArmorDirection,
    text: string,
    signal?: AbortSignal,
  ): Promise<ModelArmorVerdict> {
    const method = direction === "user_prompt" ? "sanitizeUserPrompt" : "sanitizeModelResponse";
    const endpoint = `${config.endpointBase}:${method}`;
    const payload =
      direction === "user_prompt" ? { userPromptData: { text } } : { modelResponseData: { text } };
    return sendSanitize(direction, endpoint, JSON.stringify(payload), true, signal);
  }

  return {
    sanitizeUserPrompt: (text, signal) => sanitize("user_prompt", text, signal),
    sanitizeModelResponse: (text, signal) => sanitize("model_response", text, signal),
  };
}

class TokenExchangeError extends Error {
  constructor(
    readonly reason: string,
    readonly status: number,
  ) {
    super(reason);
  }
}

function isTimeoutOrAbort(error: unknown, callerSignal?: AbortSignal): boolean {
  return Boolean(callerSignal?.aborted) || isAbortError(error) || isTimeoutError(error);
}

let cachedDefault: { key: string; client: ModelArmorClient } | undefined;
let testTransportOverride: ModelArmorClientOptions | undefined;

export function setModelArmorTransportForTesting(options?: ModelArmorClientOptions): void {
  testTransportOverride = options;
  cachedDefault = undefined;
}

export function defaultModelArmorClient(
  env: NodeJS.ProcessEnv = process.env,
): ModelArmorClient | undefined {
  const templateRaw = env[TEMPLATE_ENV]?.trim() ?? "";
  const credentialsFile = env[CREDENTIALS_FILE_ENV]?.trim() ?? "";
  if (!templateRaw && !credentialsFile) {
    cachedDefault = undefined;
    return undefined;
  }
  const key = `${templateRaw}\0${credentialsFile}`;
  if (cachedDefault?.key === key) return cachedDefault.client;
  const config = gmailScreenConfigFromEnv(env);
  if (!config) return undefined;
  const client = createModelArmorClient(config, testTransportOverride);
  cachedDefault = { key, client };
  return client;
}
