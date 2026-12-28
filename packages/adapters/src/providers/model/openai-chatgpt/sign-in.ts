import { createHash, createHmac, randomBytes } from "node:crypto";
import type { AuthInteraction, OAuthAuth, OAuthCredential } from "@earendil-works/pi-ai";
import {
  SIGN_IN_ADDRESS_ERROR,
  SIGN_IN_OTHER_ACCOUNT_ERROR,
  SIGN_IN_PLAN_REFUSED_ERROR,
} from "@secondfire/contracts";
import { deadlineSignal, readBoundedJsonResponse, retry } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";
import type { JWTPayload } from "jose";
import { modelSignInHostId } from "./provider-id.js";

// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
const ISSUER = "https://auth.openai.com";
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const KEYS_URL = `${ISSUER}/.well-known/jwks.json`;
const DISCOVERY_URL = `${ISSUER}/.well-known/openid-configuration`;
const RESOURCE = "https://api.openai.com/v1";
/** OpenAI only sends the browser back to the computer it runs on. */
const REDIRECT_URI = "http://127.0.0.1:1455/auth/callback";
/** Registers a client for this person and workspace; the callback names the one issued. */
const NEW_CLIENT_ID = "dynamic_agent_client";
const APP_NAME = "Secondfire";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
const ATTEMPTS = 3;
const ATTEMPT_DELAY_MS = 300;

/** Refusals after which a refresh token never works again. */
const DEAD_REFRESH_CODES = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);

/** What a later sign-in on the same connection reuses, so its limits in ChatGPT stay. */
export type KnownChatGptSignIn = { clientId: string; accountId: string };

export type ChatGptPlanCredential = OAuthCredential &
  KnownChatGptSignIn & { scopes: string[]; email?: string };

type Options = { fetch?: typeof fetch };
type LoginOptions = Options & { verifier?: string; known?: KnownChatGptSignIn };
type Tokens = {
  access: string;
  refresh?: string;
  idToken?: string;
  expires: number;
  scopes?: string[];
};

class ServiceError extends Error {
  constructor(
    step: string,
    readonly status: number,
    code = "request_refused",
  ) {
    super(`ChatGPT ${step} failed (${status}): {"error":"${code}"}`);
  }
}

export function isChatGptPlanCredential(
  credential: OAuthCredential,
): credential is ChatGptPlanCredential {
  return typeof credential.clientId === "string" && Array.isArray(credential.scopes);
}

export function createChatGptPlanLogin(options: LoginOptions = {}) {
  const { known } = options;
  return async (interaction: AuthInteraction): Promise<ChatGptPlanCredential> => {
    const hostId = modelSignInHostId();
    if (!hostId) throw new Error("This installation has no sign-in host id.");
    const signal = interaction.signal ?? new AbortController().signal;
    // Another API process can finish this sign-in with the verifier alone.
    const verifier = options.verifier ?? randomBytes(32).toString("base64url");
    const derived = (use: string) => createHmac("sha256", verifier).update(use).digest("base64url");
    const state = derived("state");
    const nonce = derived("nonce");
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: known?.clientId ?? NEW_CLIENT_ID,
      ...(known ? {} : { agent_name_hint: APP_NAME }),
      ext_agent_host_id: hostId,
      response_type: "code",
      redirect_uri: REDIRECT_URI,
      scope: SCOPE,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    interaction.notify({ type: "auth_url", url: url.toString() });
    const pasted = await interaction.prompt({
      type: "manual_code",
      message: "Paste the address the browser was sent to:",
      signal,
    });
    const { code, clientId } = readCallback(pasted, state, known?.clientId);
    const tokens = await requestTokens(
      "token exchange",
      {
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        code_verifier: verifier,
        redirect_uri: REDIRECT_URI,
        resource: RESOURCE,
      },
      { ...options, signal },
    );
    try {
      return await verifiedCredential(tokens, { clientId, nonce, known, signal, ...options });
    } catch (error) {
      // Nothing keeps these tokens, so none may stay usable.
      if (tokens.refresh) await revokeToken(tokens.refresh, clientId, options);
      throw error;
    }
  };
}

async function verifiedCredential(
  tokens: Tokens,
  expected: LoginOptions & { clientId: string; nonce: string; signal: AbortSignal },
): Promise<ChatGptPlanCredential> {
  const { clientId, known } = expected;
  const identity = await verifiedIdentity(tokens.idToken, expected);
  if (known && identity.sub !== known.accountId) throw new Error(SIGN_IN_OTHER_ACCOUNT_ERROR);
  // An identity alone does not allow plan use: the person can sign in and refuse it.
  if (!tokens.scopes?.includes(PLAN_SCOPE)) throw new Error(SIGN_IN_PLAN_REFUSED_ERROR);
  if (!tokens.refresh) throw new Error("ChatGPT sign-in returned no refresh token.");
  return {
    type: "oauth",
    access: tokens.access,
    refresh: tokens.refresh,
    expires: tokens.expires,
    accountId: identity.sub,
    clientId,
    scopes: tokens.scopes,
    ...(typeof identity.email === "string" ? { email: identity.email } : {}),
  };
}

/** The desktop app sends `code#state` when the address names no registration. */
const COMPACT_CALLBACK = /^(\S+)#([^#\s]+)$/;

function callbackParams(value: string): URLSearchParams {
  if (/^https?:/i.test(value) && URL.canParse(value)) return new URL(value).searchParams;
  const params = new URLSearchParams(value);
  const [, code, state] = COMPACT_CALLBACK.exec(value) ?? [];
  return code && state && !params.has("state") ? new URLSearchParams({ code, state }) : params;
}

function readCallback(
  pasted: string,
  state: string,
  knownClientId: string | undefined,
): { code: string; clientId: string } {
  const params = callbackParams(pasted.trim());
  const one = (name: string) => {
    const values = params.getAll(name);
    return values.length === 1 ? values[0]?.trim() || undefined : undefined;
  };
  const returnedState = one("state");
  if (!returnedState) throw new Error(SIGN_IN_ADDRESS_ERROR);
  if (returnedState !== state) throw new Error("OAuth state mismatch.");
  if (params.has("error"))
    throw new Error(one("error") === "access_denied" ? "access_denied" : "Sign-in was refused.");
  const code = one("code");
  if (params.getAll("client_id").length > 1) throw new Error(SIGN_IN_ADDRESS_ERROR);
  // OpenAI may leave out the registration of an app it already knows.
  const clientId = one("client_id") ?? knownClientId;
  if (!code || !clientId || clientId === NEW_CLIENT_ID) throw new Error(SIGN_IN_ADDRESS_ERROR);
  if (knownClientId && clientId !== knownClientId) throw new Error(SIGN_IN_OTHER_ACCOUNT_ERROR);
  return { code, clientId };
}

async function verifiedIdentity(
  idToken: string | undefined,
  expected: Options & { clientId: string; nonce: string; signal: AbortSignal },
): Promise<JWTPayload & { sub: string }> {
  if (!idToken) throw new Error("ChatGPT sign-in returned no identity.");
  const { createLocalJWKSet, jwtVerify } = await import("jose");
  // The code is already spent, so a passing failure here is worth another try.
  const keys = await retry(
    () => readJson(KEYS_URL, "key lookup", {}, expected),
    retryOptions(expected.signal),
  );
  const { payload } = await jwtVerify(
    idToken,
    createLocalJWKSet({ keys: Array.isArray(keys.keys) ? keys.keys : [] }),
    {
      algorithms: ["RS256"],
      issuer: ISSUER,
      audience: expected.clientId,
      requiredClaims: ["exp", "sub"],
      clockTolerance: 5,
    },
  );
  if (payload.nonce !== expected.nonce) throw new Error("ChatGPT identity nonce mismatch.");
  if (!payload.sub) throw new Error("ChatGPT sign-in returned no identity.");
  return { ...payload, sub: payload.sub };
}

/** Exchanges the stored refresh token. Callers hold the credential's database lock. */
export async function refreshChatGptPlanCredential(
  credential: OAuthCredential,
  signal: AbortSignal,
  options: Options = {},
): Promise<ChatGptPlanCredential> {
  if (!isChatGptPlanCredential(credential))
    throw new Error("Stored ChatGPT sign-in is incomplete.");
  let tokens: Tokens;
  try {
    tokens = await requestTokens(
      "token refresh",
      {
        grant_type: "refresh_token",
        client_id: credential.clientId,
        refresh_token: credential.refresh,
        resource: RESOURCE,
      },
      { ...options, signal },
    );
  } catch (error) {
    // Credential retirement recognizes OAuth's own name for all of these.
    if (error instanceof ServiceError && DEAD_REFRESH_CODES.has(codeOf(error)))
      throw new ServiceError("token refresh", error.status, "invalid_grant");
    throw error;
  }
  if (tokens.scopes && !tokens.scopes.includes(PLAN_SCOPE))
    throw new ServiceError("token refresh", 403, "invalid_grant");
  return {
    ...credential,
    access: tokens.access,
    refresh: tokens.refresh ?? credential.refresh,
    expires: tokens.expires,
    scopes: tokens.scopes ?? credential.scopes,
    // A different account is refused by the caller before anything is saved.
    accountId: subjectOf(tokens.idToken) ?? credential.accountId,
  };
}

const codeOf = (error: ServiceError) => /"error":"([^"]*)"/.exec(error.message)?.[1] ?? "";

/** Read straight from the token endpoint over TLS, only to compare it with the stored account. */
function subjectOf(idToken: string | undefined): string | undefined {
  try {
    const claims = JSON.parse(
      Buffer.from(idToken?.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { sub?: unknown };
    return typeof claims.sub === "string" && claims.sub ? claims.sub : undefined;
  } catch {
    return undefined;
  }
}

/** Ends the sign-in at OpenAI. False means OpenAI did not confirm it. */
export function revokeChatGptPlanCredential(
  credential: ChatGptPlanCredential,
  options: Options = {},
): Promise<boolean> {
  return revokeToken(credential.refresh, credential.clientId, options);
}

async function revokeToken(token: string, clientId: string, options: Options): Promise<boolean> {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    await retry(async () => {
      const discovery = await readJson(DISCOVERY_URL, "discovery", {}, { ...options, signal });
      const endpoint = String(discovery.revocation_endpoint);
      if (discovery.issuer !== ISSUER || new URL(endpoint).origin !== ISSUER)
        throw new Error("ChatGPT named an unexpected revocation address.");
      const response = await send(
        endpoint,
        form({ token, token_type_hint: "refresh_token", client_id: clientId }),
        { ...options, signal },
      );
      await bestEffort("cancel ChatGPT revocation answer", response.body?.cancel());
      if (response.status !== 200) throw new ServiceError("revocation", response.status);
    }, retryOptions(signal));
    return true;
  } catch {
    return false;
  }
}

function retryOptions(signal: AbortSignal) {
  return {
    attempts: ATTEMPTS,
    delayMs: ATTEMPT_DELAY_MS,
    retryable: (error: unknown) =>
      error instanceof ServiceError
        ? error.status >= 500 || error.status === 429
        : error instanceof TypeError,
    signal,
  };
}

function form(fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  };
}

function send(
  url: string,
  init: RequestInit,
  { fetch: request = fetch, signal }: Options & { signal: AbortSignal },
): Promise<Response> {
  return request(url, {
    ...init,
    headers: { accept: "application/json", ...init.headers },
    redirect: "error",
    signal: deadlineSignal(REQUEST_TIMEOUT_MS, signal),
  });
}

async function readJson(
  url: string,
  step: string,
  init: RequestInit,
  options: Options & { signal: AbortSignal },
): Promise<Record<string, unknown>> {
  const response = await send(url, init, options);
  const body: unknown = await readBoundedJsonResponse(
    response,
    MAX_RESPONSE_BYTES,
    options.signal,
  ).catch((error: unknown) => {
    if (response.ok) throw error;
  });
  if (!response.ok) throw new ServiceError(step, response.status, errorCode(body));
  if (!body || typeof body !== "object") throw new Error(`ChatGPT ${step} returned no data.`);
  return body as Record<string, unknown>;
}

/** Only an error name is kept; anything else could be free text that quotes a token. */
function errorCode(body: unknown): string | undefined {
  const error = (body as { error?: unknown } | undefined)?.error;
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : error;
  return typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : undefined;
}

async function requestTokens(
  step: string,
  fields: Record<string, string>,
  options: Options & { signal: AbortSignal },
): Promise<Tokens> {
  const body = await readJson(TOKEN_URL, step, form(fields), options);
  const { access_token: access, refresh_token, id_token, expires_in: seconds, scope } = body;
  if (typeof access !== "string" || !access || !(Number(seconds) > 0))
    throw new Error(`ChatGPT ${step} returned an invalid credential.`);
  return {
    access,
    expires: Date.now() + Number(seconds) * 1000,
    ...(typeof refresh_token === "string" && refresh_token ? { refresh: refresh_token } : {}),
    ...(typeof id_token === "string" ? { idToken: id_token } : {}),
    ...(typeof scope === "string" ? { scopes: scope.split(" ").filter(Boolean) } : {}),
  };
}

export function chatGptPlanOAuth(): OAuthAuth {
  return {
    name: "ChatGPT app access",
    isSubscription: true,
    loginLabel: "Sign in with ChatGPT",
    login: (interaction) => createChatGptPlanLogin()(interaction),
    refresh: (credential, signal) => refreshChatGptPlanCredential(credential, signal),
    toAuth: async (credential) => ({ apiKey: credential.access }),
  };
}
