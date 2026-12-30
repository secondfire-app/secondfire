import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { AuthCapabilities } from "@secondfire/contracts";
import { BOT_AVATAR_FILE_PATH } from "@secondfire/contracts";
import { isPrivateNetworkAddress } from "@secondfire/contracts/network-host";
import { ClientError, isRecord, readSecondfireEnv } from "@secondfire/core";
import { SCREEN_TARGET_ENDPOINT } from "@secondfire/core/node/screen-capability";
import type { PrismaClient } from "@secondfire/db";
import {
  GUEST_ROLE,
  LIVE_ORGANIZATION,
  OrganizationInvitationEmailError,
  OrganizationInvitationNotFoundError,
} from "@secondfire/db";
import { BLOCKED_NUMBER_PROCEDURES } from "./blocked-number-procedures.js";
import { pilotCanEnterSpace } from "./data-levels.js";
import { pilotEnabled } from "./runtime.js";

export interface WebAliasAccessConfig {
  /** Normalized public origin of the restricted domain, e.g. `https://alias.example.test`. */
  origin: string;
  /** Lowercased `host` (`hostname[:port]` without default port), e.g. `alias.example.test`. */
  host: string;
  /** Designated organization ID reachable on this domain. */
  organizationId: string;
  /** Designated Space ID reachable on this domain. */
  spaceId: string;
  /** Account IDs explicitly admitted to sign in and use this domain. */
  allowedUserIds: ReadonlySet<string>;
  /**
   * True when the restricted origin is also the deployment's canonical `WEB_ORIGIN`.
   * Keeps organization/Space/identity isolation active as a server rule and denies
   * unknown/ambiguous hosts, origins, and invalid proxy metadata fail-closed.
   */
  isCanonicalOrigin?: boolean;
  /**
   * Explicit HTTP(S) origins allowed to remain separate during transition when
   * `isCanonicalOrigin` is true and traffic arrives through a trusted proxy.
   */
  transitionOrigins?: ReadonlySet<string>;
  /** Lowercased hosts corresponding to `transitionOrigins`. */
  transitionHosts?: ReadonlySet<string>;
  /**
   * Accounts that receive the full app on the canonical apex. Empty means the
   * restricted alias behaviour. A secondary alias ignores this set.
   */
  fullAccessUserIds?: ReadonlySet<string>;
}

const aliasScope = new AsyncLocalStorage<WebAliasAccessConfig | null>();
const transitionOriginScope = new AsyncLocalStorage<string | null>();

export function runWithWebAliasAccess<T>(config: WebAliasAccessConfig | null, fn: () => T): T {
  return aliasScope.run(config, fn);
}

export function currentWebAliasAccess(): WebAliasAccessConfig | null {
  return aliasScope.getStore() ?? null;
}

export function runWithWebAliasTransitionOrigin<T>(origin: string | null, fn: () => T): T {
  return transitionOriginScope.run(origin, fn);
}

export function currentWebAliasTransitionOrigin(): string | null {
  return transitionOriginScope.getStore() ?? null;
}

/** Secondary alias pins one Space. The canonical apex uses the caller's memberships. */
export function webAliasConfinesToDesignatedSpace(
  config: WebAliasAccessConfig | null | undefined,
): config is WebAliasAccessConfig {
  return config != null && config.isCanonicalOrigin !== true;
}

/**
 * True only for a listed account on the canonical apex. Membership in more
 * than one organization does not grant this.
 */
export function webAliasCanonicalFullAccess(
  config: WebAliasAccessConfig | null | undefined,
  userId: string | null | undefined,
): boolean {
  return (
    config?.isCanonicalOrigin === true &&
    typeof userId === "string" &&
    userId.length > 0 &&
    config.fullAccessUserIds?.has(userId) === true
  );
}

/** Restricted shell flags stay on unless this account has canonical full access. */
export function webAliasRestrictedFor(
  config: WebAliasAccessConfig | null | undefined,
  userId: string | null | undefined,
): boolean {
  return config != null && !webAliasCanonicalFullAccess(config, userId);
}

/** Verification identifier binding a session created on the restricted alias. */
export function webAliasSessionMarkerId(sessionId: string): string {
  return `web-alias-session:${sessionId}`;
}

/** Expected value of the alias session marker for a given config and user. */
export function webAliasSessionMarkerValue(
  config: Pick<WebAliasAccessConfig, "host" | "organizationId" | "spaceId">,
  userId: string,
): string {
  return `${config.host}:${config.organizationId}:${config.spaceId}:${userId}`;
}

function parseConfiguredOrigin(raw: string, varName: string): { origin: string; host: string } {
  const parsed = URL.parse(raw);
  if (
    !parsed ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`${varName} must be an HTTP(S) origin without path or credentials`);
  }
  return { origin: parsed.origin, host: parsed.host.toLowerCase() };
}

/**
 * Loads the optional restricted web-domain binding from environment variables.
 * Returns `null` when none of the `SECONDFIRE_WEB_ALIAS_*` variables are set.
 * Throws if partially or invalidly configured so a misconfiguration fails closed.
 * When `canonicalWebOrigin` (or `source.WEB_ORIGIN`) matches the configured origin,
 * `isCanonicalOrigin` is set to `true` so isolation remains enforced independently
 * of whether the domain is an alias or the canonical origin. Optional
 * `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS` lists explicit separate origins admitted
 * through a trusted proxy during transition. Optional
 * `SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS` lists accounts that receive the full
 * app on the canonical apex; unset or blank keeps today's restricted behaviour.
 * Set alone, with no alias binding, it is logged and ignored.
 */
export function loadWebAliasAccessConfig(
  source: NodeJS.ProcessEnv = process.env,
  canonicalWebOrigin?: string,
): WebAliasAccessConfig | null {
  const rawOrigin = readSecondfireEnv("WEB_ALIAS_ORIGIN", source)?.trim() ?? "";
  const organizationId = readSecondfireEnv("WEB_ALIAS_ORGANIZATION_ID", source)?.trim() ?? "";
  const spaceId = readSecondfireEnv("WEB_ALIAS_SPACE_ID", source)?.trim() ?? "";
  const rawUsers = readSecondfireEnv("WEB_ALIAS_ALLOWED_USER_IDS", source)?.trim() ?? "";
  const rawTransitions = readSecondfireEnv("WEB_ALIAS_TRANSITION_ORIGINS", source)?.trim() ?? "";
  const rawFull = readSecondfireEnv("WEB_ALIAS_FULL_ACCESS_USER_IDS", source)?.trim() ?? "";

  if (!rawOrigin && !organizationId && !spaceId && !rawUsers && !rawTransitions) {
    // The list does nothing without the alias binding. Stopping boot would hide an unused setting.
    if (rawFull) {
      console.error(
        "SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS is set but the web alias binding is not. The list is ignored.",
      );
    }
    return null;
  }

  if (!rawOrigin || !organizationId || !spaceId || !rawUsers) {
    throw new Error(
      "SECONDFIRE_WEB_ALIAS_ORIGIN, SECONDFIRE_WEB_ALIAS_ORGANIZATION_ID, SECONDFIRE_WEB_ALIAS_SPACE_ID, and SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS must all be set together",
    );
  }

  const parsed = parseConfiguredOrigin(rawOrigin, "SECONDFIRE_WEB_ALIAS_ORIGIN");

  const allowedUserIds = configuredUserIds(rawUsers);
  if (allowedUserIds.size === 0) {
    throw new Error("SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS must list at least one user id");
  }
  const fullAccessUserIds = configuredUserIds(rawFull);

  const transitionOrigins = new Set<string>();
  const transitionHosts = new Set<string>();
  if (rawTransitions) {
    for (const entry of rawTransitions.split(",")) {
      const trimmed = entry.trim();
      if (!trimmed) {
        throw new Error(
          "SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS must not contain empty origin entries",
        );
      }
      const transition = parseConfiguredOrigin(trimmed, "SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS");
      if (transition.origin === parsed.origin || transition.host === parsed.host) {
        throw new Error(
          "SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS must not include SECONDFIRE_WEB_ALIAS_ORIGIN",
        );
      }
      transitionOrigins.add(transition.origin);
      transitionHosts.add(transition.host);
    }
  }

  const rawCanonical = (canonicalWebOrigin ?? source.WEB_ORIGIN ?? "").trim();
  const parsedCanonical = rawCanonical ? URL.parse(rawCanonical) : null;
  const isCanonicalOrigin = Boolean(parsedCanonical && parsedCanonical.origin === parsed.origin);

  return {
    origin: parsed.origin,
    host: parsed.host,
    organizationId,
    spaceId,
    allowedUserIds,
    ...(isCanonicalOrigin ? { isCanonicalOrigin: true } : {}),
    ...(transitionOrigins.size > 0 ? { transitionOrigins, transitionHosts } : {}),
    ...(fullAccessUserIds.size > 0 ? { fullAccessUserIds } : {}),
  };
}

function configuredUserIds(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
}

/** Normalizes a Host or X-Forwarded-Host token for comparison against `URL.host`. */
export function normalizeHostHeader(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    if (end === -1) return "";
    const host = trimmed.slice(0, end + 1);
    const port = trimmed.slice(end + 1);
    if (port === ":443" || port === ":80") return host;
    return trimmed;
  }
  if (trimmed.endsWith(":443") || trimmed.endsWith(":80")) {
    return trimmed.slice(0, trimmed.lastIndexOf(":"));
  }
  return trimmed;
}

type HeaderReader =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderReader, name: string): string | null {
  if (typeof (headers as { get?: unknown }).get === "function") {
    return (headers as { get(n: string): string | null }).get(name);
  }
  const value = (headers as Record<string, string | string[] | undefined>)[name.toLowerCase()];
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "string" ? value : null;
}

const INTERNAL_PROBE_PATHS = new Set(["/health", "/ready", "/internal/health"]);
export const NATIVE_MOBILE_ORIGIN = "rakazo://";

/**
 * Returns true for native mobile app requests (`Origin: rakazo://`) on a canonical
 * restricted origin when carrying no browser `Sec-Fetch-Site` or `Cookie` headers
 * (and, if `Authorization` is present, strictly `Bearer ` session auth).
 */
export function isCanonicalNativeMobileRequest(
  headers: HeaderReader,
  config: Pick<WebAliasAccessConfig, "isCanonicalOrigin"> | null,
): boolean {
  if (!config?.isCanonicalOrigin) return false;
  if (readHeader(headers, "origin")?.trim() !== NATIVE_MOBILE_ORIGIN) return false;
  if (readHeader(headers, "sec-fetch-site") !== null) return false;
  if (readHeader(headers, "cookie")?.trim()) return false;
  const authHeader = readHeader(headers, "authorization")?.trim();
  if (authHeader && !authHeader.startsWith("Bearer ")) return false;
  return true;
}

function unmappedPeer(address: string): string {
  return address.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");
}

function parseValidHostHeader(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /[\s/\\@?#]/.test(trimmed)) return null;
  const parsed = URL.parse(`http://${trimmed}`);
  if (
    !parsed ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    parsed.hostname.endsWith(".")
  ) {
    return null;
  }
  return normalizeHostHeader(parsed.host);
}

function parseStrictHttpOrigin(
  value: string | null | undefined,
): { origin: string; host: string } | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "null" || /[\s\\]/.test(trimmed)) return null;
  const parsed = URL.parse(trimmed);
  if (
    !parsed ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    trimmed.endsWith("/")
  ) {
    return null;
  }
  return { origin: parsed.origin, host: parsed.host.toLowerCase() };
}

function parseForwardedHostHeader(value: string): {
  hosts: Set<string>;
  invalid: boolean;
} {
  const hosts = new Set<string>();
  const trimmed = value.trim();
  if (!trimmed) return { hosts, invalid: true };
  for (const element of trimmed.split(",")) {
    const part = element.trim();
    if (!part) return { hosts, invalid: true };
    for (const directive of part.split(";")) {
      const segment = directive.trim();
      if (!segment) continue;
      const eq = segment.indexOf("=");
      if (eq <= 0) return { hosts, invalid: true };
      const key = segment.slice(0, eq).trim().toLowerCase();
      if (key !== "host") continue;
      let rawHost = segment.slice(eq + 1).trim();
      if (rawHost.startsWith('"')) {
        if (!rawHost.endsWith('"') || rawHost.length < 2 || rawHost.includes("\\")) {
          return { hosts, invalid: true };
        }
        rawHost = rawHost.slice(1, -1);
      }
      const valid = parseValidHostHeader(rawHost);
      if (!valid) return { hosts, invalid: true };
      hosts.add(valid);
    }
  }
  return { hosts, invalid: false };
}

function stripHostPort(host: string): string {
  if (!host) return "";
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(0, end + 1);
  }
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

function isLocalListenerHost(host: string): boolean {
  const name = stripHostPort(host);
  if (!name) return true;
  if (name === "localhost" || name === "127.0.0.1" || name === "[::1]") return true;
  return !name.includes(".");
}

/**
 * Verifies a direct, unauthenticated internal liveness/readiness probe
 * (`/health`, `/ready`, `/internal/health`). Rejects any proxied request,
 * public network peer, browser/auth header, or non-local host.
 */
export function isInternalHealthProbe(
  method: string,
  pathname: string,
  headers: HeaderReader,
  config: WebAliasAccessConfig,
  peer?: string,
): boolean {
  if (!config.isCanonicalOrigin) return false;
  const upper = method.toUpperCase();
  if (upper !== "GET" && upper !== "HEAD") return false;
  if (!INTERNAL_PROBE_PATHS.has(pathname)) return false;
  return (
    readHeader(headers, "authorization") === null && isDirectPrivateListener(headers, config, peer)
  );
}

function isDirectPrivateListener(
  headers: HeaderReader,
  config: WebAliasAccessConfig,
  peer?: string,
): boolean {
  if (peer !== undefined && !isPrivateNetworkAddress(unmappedPeer(peer))) return false;
  if (readHeader(headers, "x-forwarded-host") !== null) return false;
  if (readHeader(headers, "x-forwarded-for") !== null) return false;
  if (readHeader(headers, "x-forwarded-proto") !== null) return false;
  if (readHeader(headers, "forwarded") !== null) return false;
  if (readHeader(headers, "x-real-ip") !== null) return false;
  if (readHeader(headers, "origin") !== null) return false;
  if (readHeader(headers, "cookie") !== null) return false;
  const rawHost = readHeader(headers, "host");
  if (rawHost !== null && rawHost.trim() !== "") {
    const host = parseValidHostHeader(rawHost);
    if (!host || host === config.host || config.transitionHosts?.has(host)) return false;
    if (!isLocalListenerHost(host)) return false;
  }
  return true;
}

export type WebAliasRequestDecision =
  | "internal-probe"
  | "internal-screen-target"
  | "restricted"
  | "transition"
  | "unrestricted"
  | "deny";

export interface WebAliasRequestClassification {
  decision: WebAliasRequestDecision;
  /** Validated transition origin from `config.transitionOrigins` when `decision === "transition"`. */
  transitionOrigin?: string;
}

function findConfiguredTransitionOrigin(
  host: string,
  config: WebAliasAccessConfig,
): string | undefined {
  if (!config.transitionOrigins) return undefined;
  for (const origin of config.transitionOrigins) {
    const parsed = URL.parse(origin);
    if (parsed && parsed.host.toLowerCase() === host) return origin;
  }
  return undefined;
}

/**
 * Classifies an incoming request against the restricted-domain policy and, for
 * `"transition"` decisions, returns the exact server-configured transition origin
 * (never derived from raw client text).
 */
export function resolveWebAliasRequest(
  method: string,
  pathname: string,
  headers: HeaderReader,
  config: WebAliasAccessConfig | null,
  options: { trustedProxy: boolean; peer?: string },
): WebAliasRequestClassification {
  if (!config) return { decision: "unrestricted" };
  // The web proxy calls the API directly, not through either public origin. Only its
  // own screen endpoint can use this route; that handler verifies the secret and capability.
  if (config.isCanonicalOrigin && pathname === SCREEN_TARGET_ENDPOINT) {
    const direct =
      method.toUpperCase() === "POST" &&
      options.peer !== undefined &&
      readHeader(headers, "sec-fetch-site") === null &&
      isDirectPrivateListener(headers, config, options.peer);
    return { decision: direct ? "internal-screen-target" : "deny" };
  }
  if (isInternalHealthProbe(method, pathname, headers, config, options.peer)) {
    return { decision: "internal-probe" };
  }

  const rawHost = readHeader(headers, "host");
  const hasHost = rawHost !== null && rawHost.trim() !== "";
  const validHost = hasHost ? parseValidHostHeader(rawHost) : null;

  const rawOrigin = readHeader(headers, "origin");
  const isNativeMobileOrigin =
    config.isCanonicalOrigin === true &&
    rawOrigin?.trim() === NATIVE_MOBILE_ORIGIN &&
    readHeader(headers, "sec-fetch-site") === null &&
    !readHeader(headers, "cookie")?.trim();
  const parsedOrigin =
    rawOrigin !== null && !isNativeMobileOrigin ? parseStrictHttpOrigin(rawOrigin) : null;

  const rawXfh = readHeader(headers, "x-forwarded-host");
  const xfhHosts = new Set<string>();
  let xfhInvalid = false;
  if (rawXfh !== null) {
    const parts = rawXfh.split(",");
    if (parts.length === 0 || rawXfh.trim() === "") {
      xfhInvalid = true;
    } else {
      for (const part of parts) {
        const parsed = parseValidHostHeader(part);
        if (!parsed) {
          xfhInvalid = true;
        } else {
          xfhHosts.add(parsed);
        }
      }
    }
  }
  const xfhAmbiguous = xfhHosts.size > 1;
  const xfhHost = !xfhInvalid && xfhHosts.size === 1 ? [...xfhHosts][0]! : null;

  const rawForwarded = readHeader(headers, "forwarded");
  const forwarded = rawForwarded !== null ? parseForwardedHostHeader(rawForwarded) : null;
  const forwardedInvalid = Boolean(forwarded && (forwarded.invalid || forwarded.hosts.size > 1));
  const forwardedHost =
    forwarded && !forwardedInvalid && forwarded.hosts.size === 1 ? [...forwarded.hosts][0]! : null;

  if (config.isCanonicalOrigin) {
    if (hasHost && validHost === null) return { decision: "deny" };
    if (rawOrigin !== null && !isNativeMobileOrigin && parsedOrigin === null) {
      return { decision: "deny" };
    }
    if (xfhInvalid || xfhAmbiguous || forwardedInvalid) return { decision: "deny" };
    if (!options.trustedProxy && (rawXfh !== null || rawForwarded !== null)) {
      return { decision: "deny" };
    }
    if (xfhHost && forwardedHost && xfhHost !== forwardedHost) return { decision: "deny" };

    const proxyHost = xfhHost ?? forwardedHost;
    if (proxyHost) {
      if (proxyHost === config.host) {
        if (!isNativeMobileOrigin && parsedOrigin && parsedOrigin.origin !== config.origin) {
          return { decision: "deny" };
        }
        return { decision: "restricted" };
      }
      if (config.transitionHosts?.has(proxyHost)) {
        const transitionOrigin = findConfiguredTransitionOrigin(proxyHost, config);
        if (!transitionOrigin) return { decision: "deny" };
        if (
          !isNativeMobileOrigin &&
          parsedOrigin &&
          (parsedOrigin.origin !== transitionOrigin || parsedOrigin.host !== proxyHost)
        ) {
          return { decision: "deny" };
        }
        return { decision: "transition", transitionOrigin };
      }
      return { decision: "deny" };
    }

    if (validHost === config.host) {
      if (!isNativeMobileOrigin && parsedOrigin && parsedOrigin.origin !== config.origin) {
        return { decision: "deny" };
      }
      return { decision: "restricted" };
    }
    if (validHost && config.transitionHosts?.has(validHost)) {
      if (!options.trustedProxy) return { decision: "deny" };
      const transitionOrigin = findConfiguredTransitionOrigin(validHost, config);
      if (!transitionOrigin) return { decision: "deny" };
      if (
        !isNativeMobileOrigin &&
        parsedOrigin &&
        (parsedOrigin.origin !== transitionOrigin || parsedOrigin.host !== validHost)
      ) {
        return { decision: "deny" };
      }
      return { decision: "transition", transitionOrigin };
    }
    return { decision: "deny" };
  }

  // Secondary alias mode (`config.origin !== WEB_ORIGIN`)
  if (validHost === config.host) return { decision: "restricted" };
  if (
    parsedOrigin &&
    (parsedOrigin.origin === config.origin || parsedOrigin.host === config.host)
  ) {
    return { decision: "restricted" };
  }
  if (rawXfh !== null) {
    const mentionsAlias = rawXfh
      .split(",")
      .some((entry) => normalizeHostHeader(entry) === config.host);
    if (mentionsAlias && (options.trustedProxy || rawOrigin === null)) {
      return { decision: xfhInvalid || xfhAmbiguous ? "deny" : "restricted" };
    }
  }
  return { decision: "unrestricted" };
}

/**
 * Classifies an incoming request against the restricted-domain policy:
 * - `"unrestricted"`: policy disabled, or non-restricted canonical traffic in alias mode.
 * - `"internal-probe"`: verified direct private-network health/readiness probe.
 * - `"internal-screen-target"`: direct private-network screen proxy authorization request.
 * - `"restricted"`: traffic targeting the restricted domain (enforces org/Space/identity scope).
 * - `"transition"`: traffic targeting an explicitly configured transition origin via a trusted proxy.
 * - `"deny"`: fail-closed refusal for unknown/ambiguous host or origin, or invalid/untrusted proxy metadata.
 */
export function classifyWebAliasRequest(
  method: string,
  pathname: string,
  headers: HeaderReader,
  config: WebAliasAccessConfig | null,
  options: { trustedProxy: boolean; peer?: string },
): WebAliasRequestDecision {
  return resolveWebAliasRequest(method, pathname, headers, config, options).decision;
}

/**
 * Boolean helper indicating whether the request must be governed (restricted or denied)
 * by the configured restricted-domain policy.
 */
export function isWebAliasRequest(
  headers: HeaderReader,
  config: WebAliasAccessConfig | null,
  options: { trustedProxy: boolean; peer?: string },
): boolean {
  const decision = classifyWebAliasRequest("GET", "/", headers, config, options);
  return decision === "restricted" || decision === "deny";
}

/**
 * Fail-closed origin/CSRF and proxy-ambiguity guard for requests on the restricted web alias:
 * - Conflicting multi-host `X-Forwarded-Host` headers are rejected.
 * - State-changing methods (`POST`, `PUT`, `PATCH`, `DELETE`) must carry `Origin === config.origin`
 *   (and `Sec-Fetch-Site: same-origin` when present).
 * - Cookie-bearing `GET`/`HEAD` requests must not carry a foreign `Origin` or an ambiguous/cross-site `Sec-Fetch-Site`.
 */
export function isWebAliasOriginAllowed(
  method: string,
  headers: HeaderReader,
  config: WebAliasAccessConfig,
  pathname?: string,
): boolean {
  const upper = method.toUpperCase();
  if (upper === "OPTIONS") return true;
  const forwardedHost = readHeader(headers, "x-forwarded-host");
  if (forwardedHost) {
    const distinctHosts = new Set(
      forwardedHost
        .split(",")
        .map((entry) => normalizeHostHeader(entry))
        .filter(Boolean),
    );
    if (distinctHosts.size > 1) return false;
  }
  const origin = readHeader(headers, "origin");
  if (isCanonicalNativeMobileRequest(headers, config)) {
    return true;
  }
  const site = readHeader(headers, "sec-fetch-site")?.trim().toLowerCase();
  if (upper !== "GET" && upper !== "HEAD") {
    if (origin === null || URL.parse(origin)?.origin !== config.origin) return false;
    if (site && site !== "same-origin") return false;
    return true;
  }
  if (origin !== null) {
    return URL.parse(origin)?.origin === config.origin;
  }
  if (readHeader(headers, "cookie") && site && site !== "same-origin" && site !== "none") {
    const mode = readHeader(headers, "sec-fetch-mode")?.trim().toLowerCase();
    const dest = readHeader(headers, "sec-fetch-dest")?.trim().toLowerCase();
    const isEmailLinkNavigation =
      config.isCanonicalOrigin === true &&
      mode === "navigate" &&
      dest === "document" &&
      typeof pathname === "string" &&
      (pathname === "/api/auth/verify-email" ||
        /^\/api\/auth\/reset-password\/[^/]+$/.test(pathname));
    if (!isEmailLinkNavigation) return false;
  }
  return true;
}

const ALLOWED_ALIAS_AUTH_PATHS = new Set(["/sign-in/email", "/get-session", "/sign-out"]);
const ALLOWED_CANONICAL_ACCOUNT_AUTH_PATHS = new Set([
  "/account-security",
  "/confirm-identity",
  "/change-email",
  "/verify-email",
  "/request-password-reset",
  "/reset-password/:token",
  "/reset-password",
]);

export function isWebAliasAuthPathAllowed(
  path: string,
  config?: Pick<WebAliasAccessConfig, "isCanonicalOrigin" | "fullAccessUserIds"> | null,
  userId?: string | null,
): boolean {
  if (ALLOWED_ALIAS_AUTH_PATHS.has(path)) return true;
  if (config?.isCanonicalOrigin === true && ALLOWED_CANONICAL_ACCOUNT_AUTH_PATHS.has(path)) {
    return true;
  }
  // Exchange has no session yet. Canonical only; the handler checks the code's account.
  if (path === "/phone-pairing/exchange") return config?.isCanonicalOrigin === true;
  if (!FULL_ACCESS_AUTH_PATHS.has(path)) return false;
  return webAliasCanonicalFullAccess(config as WebAliasAccessConfig, userId);
}

/**
 * Default-deny HTTP surface check for the restricted domain.
 * Only web email/password auth, RPC, and verified Space-bound direct resources pass.
 * When `config.isCanonicalOrigin` is true, also admits the minimal self-identity Account
 * and password-recovery endpoints (change-email, verify-email, confirm-identity,
 * account-security, and password reset). Exports, imports, and async send queues stay closed.
 */
export function isWebAliasHttpPathAllowed(
  method: string,
  pathname: string,
  config?: Pick<WebAliasAccessConfig, "isCanonicalOrigin"> | null,
): boolean {
  const upper = method.toUpperCase();
  if (upper === "OPTIONS") return true;
  if ((upper === "GET" || upper === "HEAD") && pathname === "/api/mobile-updates/manifest") {
    return true;
  }
  if (upper === "GET" && pathname === "/api/auth/capabilities") return true;
  if (pathname.startsWith("/api/auth/")) {
    const sub = pathname.slice("/api/auth".length);
    if (upper === "POST" && (sub === "/sign-in/email" || sub === "/sign-out")) return true;
    if (upper === "GET" && sub === "/get-session") return true;
    if (config?.isCanonicalOrigin === true) {
      if (upper === "GET" && sub === "/account-security") return true;
      if (upper === "GET" && sub === "/verify-email") return true;
      if (upper === "GET" && /^\/reset-password\/[^/]+$/.test(sub)) return true;
      if (
        upper === "POST" &&
        (sub === "/confirm-identity" ||
          sub === "/change-email" ||
          sub === "/request-password-reset" ||
          sub === "/reset-password")
      ) {
        return true;
      }
      // A phone redeems a code before it has a session. The exchange handler
      // still refuses a code whose account is not on the full-access list.
      if (upper === "POST" && sub === "/phone-pairing/exchange") return true;
    }
    return false;
  }
  if (pathname.startsWith("/rpc/")) return true;
  if (upper === "POST" && pathname === "/api/artifacts") return true;
  if (upper === "GET" && /^\/api\/artifacts\/[^/]+$/.test(pathname)) return true;
  if (
    upper === "GET" &&
    pathname.startsWith(`${BOT_AVATAR_FILE_PATH}/`) &&
    pathname.slice(BOT_AVATAR_FILE_PATH.length + 1).split("/").length === 3
  ) {
    return true;
  }
  if (
    upper === "GET" &&
    (/^\/api\/v1\/pages\/[^/]+\/app\.webmanifest$/.test(pathname) ||
      /^\/api\/v1\/pages\/[^/]+\/app-icon\/[^/]+$/.test(pathname))
  ) {
    return true;
  }
  // Confined Pratiche & shell bootstrap read/send endpoints (excluding async chat-queue and out-of-scope writes)
  if (
    upper === "GET" &&
    (pathname === "/api/secondfire/appearance" ||
      pathname === "/api/secondfire/menu" ||
      pathname === "/api/secondfire/workspace" ||
      pathname === "/api/secondfire/chats" ||
      pathname === "/api/secondfire/projects" ||
      pathname === "/api/secondfire/teams" ||
      pathname === "/api/secondfire/sources" ||
      /^\/api\/secondfire\/chats\/[^/]+$/.test(pathname) ||
      /^\/api\/secondfire\/chats\/[^/]+\/messages$/.test(pathname) ||
      /^\/api\/secondfire\/source-versions\/[^/]+$/.test(pathname))
  ) {
    return true;
  }
  if (upper === "POST" && /^\/api\/secondfire\/chats\/[^/]+\/messages$/.test(pathname)) {
    return true;
  }
  return upper === "GET" && pathname === "/api/monitoring/config";
}

const FULL_ACCESS_AUTH_PATHS = new Set([
  "/phone-pairing/create",
  "/phone-pairing/list",
  "/phone-pairing/revoke",
  "/account-switching/accounts",
  "/account-switching/switch",
  "/account-switching/remember",
]);

/**
 * HTTP paths the restricted alias refuses, which a canonical full-access
 * account may call. Sign-up, first-account, and account deletion are not in
 * this set. WebSocket upgrades are decided on the upgrade listener, not here.
 * `/theme.js`, `/computer-screen/`, and `/downloads/desktop/` are static files
 * on the web origin; this gate never sees them.
 */
export function webAliasFullAccessHttpPath(method: string, pathname: string): boolean {
  const upper = method.toUpperCase();
  if (upper === "GET" && pathname === "/api/account/export") return true;
  if (upper === "POST" && pathname === "/api/account/import") return true;
  if (pathname === "/api/v1" || pathname.startsWith("/api/v1/")) return true;
  if (pathname === "/api/secondfire" || pathname.startsWith("/api/secondfire/")) return true;
  if (upper === "POST" && (pathname === "/api/voice/speak" || pathname === "/api/voice/transcribe"))
    return true;
  if (pathname === "/api/devices" || pathname.startsWith("/api/devices/")) return true;
  if ((upper === "GET" || upper === "POST") && pathname === "/api/bots/export") return true;
  if (upper === "GET" && pathname === "/api/audit-events/export") return true;
  if (!pathname.startsWith("/api/auth/")) return false;
  const sub = pathname.slice("/api/auth".length);
  if (sub === "/phone-pairing/exchange") return upper === "POST";
  if (sub === "/phone-pairing/create" || sub === "/phone-pairing/revoke") return upper === "POST";
  if (sub === "/phone-pairing/list" || sub === "/account-switching/accounts")
    return upper === "GET";
  if (sub === "/account-switching/switch" || sub === "/account-switching/remember")
    return upper === "POST";
  return false;
}

export function webAliasFullAccessHttpAllowed(
  config: WebAliasAccessConfig | null | undefined,
  method: string,
  pathname: string,
  userId: string | null | undefined,
): boolean {
  return (
    webAliasFullAccessHttpPath(method, pathname) && webAliasCanonicalFullAccess(config, userId)
  );
}

const PENDING_INVITE_PROCEDURES = new Set([
  "organizations/invitations/preview",
  "organizations/invitations/accept",
]);

/**
 * Explicit allowlist of RPC procedures available to active Space members on the
 * restricted web alias. Everything not listed here (including exports, share-link
 * visibility changes, org/space administration, API keys, devices, messaging,
 * billing, phone calls, and audit logs) is denied by default.
 */
export const ALLOWED_ALIAS_MEMBER_RPC_PROCEDURES = new Set([
  // Shell, navigation, and account preferences
  "health",
  "bootstrap",
  "me",
  "spaces/list",
  "organizations/list",
  "organizations/invitations/preview",
  "organizations/invitations/accept",
  "preferences/update",
  "preferences/adoptTimezone",
  "notifications/subscribe",
  // Bots, sections, and groups in the designated Space
  "bots/list",
  "bots/listArchived",
  "bots/get",
  "bots/update",
  "bots/reorder",
  "bots/archive",
  "bots/restore",
  "bots/remove",
  "bots/removePreview",
  "bots/duplicate",
  "bots/restoreInstructions",
  "bots/setAccess",
  "bots/setComputer",
  "botSections/create",
  "botSections/update",
  "botSections/remove",
  "groups/list",
  "groups/listArchived",
  "groups/get",
  "groups/create",
  "groups/update",
  "groups/duplicate",
  "groups/archive",
  "groups/restore",
  "groups/remove",
  // Threads, runs, and Space-bound attachments
  "threads/get",
  "threads/head",
  "threads/messages",
  "threads/send",
  "threads/sendWithRoutines",
  "threads/followUp",
  "threads/retry",
  "threads/stop",
  "threads/stopHelper",
  "threads/clear",
  "threads/markRead",
  "threads/markUnread",
  "threads/snooze",
  "threads/react",
  "threads/answer",
  "threads/answerToolQuestion",
  "threads/setPin",
  "threads/skipImage",
  "threads/subscribe",
  "runs/list",
  "artifacts/list",
  "artifacts/listSpace",
  "artifacts/listVersions",
  "artifacts/create",
  "artifacts/get",
  "artifacts/markUp",
  "artifacts/remove",
  // Private Space pages (excluding pages/setVisibility)
  "pages/list",
  "pages/get",
  "pages/rename",
  "pages/pin",
  "pages/remove",
  "pages/readSource",
  "pages/followSource",
  "pages/ask",
  "pages/routineAction",
  // Search, pins, models, routines, consent, and Space-scoped usage
  "search/query",
  "links/favicon",
  "pins/pin",
  "pins/unpin",
  "models/list",
  "models/forRole",
  "models/role",
  "routines/list",
  "routines/listForMentions",
  "routines/create",
  "routines/update",
  "routines/remove",
  "routines/testRun",
  "routines/runFromPage",
  "aiConsent/status",
  "aiConsent/allow",
  "aiConsent/decline",
  "spacePolicy/get",
  "spaceSettings/browser",
  ...BLOCKED_NUMBER_PROCEDURES,
  "spaceSettings/setBrowser",
  "spaceSettings/overrides",
  "spaceSettings/setOverride",
  "usage/summary",
  "usage/breakdown",
]);

export function isWebAliasPendingInviteProcedure(procedure: string): boolean {
  return PENDING_INVITE_PROCEDURES.has(procedure);
}

export function isWebAliasRpcProcedureAllowed(
  procedure: string,
  mode: "member" | "pending-invite",
  fullAccess = false,
): boolean {
  if (mode === "pending-invite") return PENDING_INVITE_PROCEDURES.has(procedure);
  if (fullAccess) return true;
  return ALLOWED_ALIAS_MEMBER_RPC_PROCEDURES.has(procedure);
}

/**
 * Recursively rejects any RPC input parameter naming a Space or Organization
 * outside the caller's reachable perimeter. A secondary alias allows only the
 * designated target. On the canonical apex, `active` is the membership this
 * request already resolved; without it the designated target still applies.
 */
export function assertWebAliasRpcInputAllowed(
  input: unknown,
  config: WebAliasAccessConfig,
  active?: { spaceId: string; organizationId: string },
): void {
  const allowedSpace = config.isCanonicalOrigin && active ? active.spaceId : config.spaceId;
  const allowedOrganization =
    config.isCanonicalOrigin && active ? active.organizationId : config.organizationId;
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      if (
        key === "spaceId" &&
        typeof entry === "string" &&
        entry.length > 0 &&
        entry !== allowedSpace
      ) {
        throw new ClientError("FORBIDDEN", "This Space is not available on this address.");
      }
      if (
        key === "organizationId" &&
        typeof entry === "string" &&
        entry.length > 0 &&
        entry !== allowedOrganization
      ) {
        throw new ClientError("FORBIDDEN", "This organization is not available on this address.");
      }
      if (key === "spaceIds" && Array.isArray(entry)) {
        for (const id of entry) {
          if (typeof id === "string" && id.length > 0 && id !== allowedSpace) {
            throw new ClientError("FORBIDDEN", "This Space is not available on this address.");
          }
        }
      }
      if (isRecord(entry) || Array.isArray(entry)) visit(entry, depth + 1);
    }
  };
  visit(input, 0);
}

/**
 * Restricts `/api/auth/capabilities` on the restricted domain to web email/password sign-in,
 * keeping password recovery available only when the restricted domain is also the canonical origin.
 */
export function webAliasAuthCapabilities(
  capabilities: AuthCapabilities,
  config?: Pick<WebAliasAccessConfig, "isCanonicalOrigin" | "origin"> | null,
): AuthCapabilities {
  const canonical = config?.isCanonicalOrigin === true;
  return {
    ...capabilities,
    sso: null,
    providers: [],
    passwordReset: canonical ? capabilities.passwordReset : false,
    resetUrl:
      canonical && capabilities.passwordReset
        ? new URL("/reset-password", config.origin).href
        : null,
    emailCode: false,
    registrationOpen: false,
    firstAccountSetup: undefined,
    passkeyRpId: null,
    nativePasskeys: { ios: false, android: false },
    passkeySignInUrl: null,
    demoAccount: null,
  };
}

function webAliasTransitionFallbackOrigin(
  canonicalWebOrigin: string,
  config: WebAliasAccessConfig | null,
  transitionOrigin: string | null,
): string {
  const validatedTransition =
    config?.isCanonicalOrigin && transitionOrigin && config.transitionOrigins?.has(transitionOrigin)
      ? transitionOrigin
      : config?.isCanonicalOrigin && config.transitionOrigins && config.transitionOrigins.size > 0
        ? [...config.transitionOrigins][0]!
        : null;
  return validatedTransition ?? canonicalWebOrigin;
}

/**
 * Selects the public origin for an organization invitation using only server-configured origins:
 * - Invitations to the reserved organization always emit on `config.origin` (e.g. `https://secondfire.app`).
 * - Invitations to other organizations emit on the validated request transition origin when present,
 *   or on the first configured transition origin when the restricted domain is canonical, keeping
 *   `canonicalWebOrigin` otherwise.
 */
export function webAliasInvitationUrl(
  organizationId: string,
  invitationId: string,
  canonicalWebOrigin: string,
  config: WebAliasAccessConfig | null = loadWebAliasAccessConfig(process.env, canonicalWebOrigin),
  transitionOrigin: string | null = currentWebAliasTransitionOrigin(),
): string {
  const base =
    config && organizationId === config.organizationId
      ? config.origin
      : webAliasTransitionFallbackOrigin(canonicalWebOrigin, config, transitionOrigin);
  return new URL(`/join/${invitationId}`, base).toString();
}

/**
 * Selects the public origin for a Space invite link:
 * - For the reserved organization, always keeps `canonicalWebOrigin` (a secondary alias refuses
 *   `spaces/invites/*`, whereas on a canonical apex `canonicalWebOrigin` equals `config.origin`).
 * - For other organizations, emits on the validated request transition origin or the first
 *   configured transition origin when canonical, keeping `canonicalWebOrigin` otherwise.
 */
export function webAliasSpaceInviteUrl(
  organizationId: string,
  token: string,
  canonicalWebOrigin: string,
  config: WebAliasAccessConfig | null = loadWebAliasAccessConfig(process.env, canonicalWebOrigin),
  transitionOrigin: string | null = currentWebAliasTransitionOrigin(),
): string {
  const base =
    config && organizationId === config.organizationId
      ? canonicalWebOrigin
      : webAliasTransitionFallbackOrigin(canonicalWebOrigin, config, transitionOrigin);
  return new URL(`/invite/${token}`, base).toString();
}

/** Looks up the Space's organization only when web-alias access is active and formats its invite URL. */
export async function resolveWebAliasSpaceInviteUrl(
  prisma: Pick<PrismaClient, "space">,
  spaceId: string,
  token: string,
  canonicalWebOrigin: string,
  config: WebAliasAccessConfig | null = loadWebAliasAccessConfig(process.env, canonicalWebOrigin),
  transitionOrigin: string | null = currentWebAliasTransitionOrigin(),
): Promise<string> {
  if (!config) return new URL(`/invite/${token}`, canonicalWebOrigin).toString();
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  return space
    ? webAliasSpaceInviteUrl(
        space.organizationId,
        token,
        canonicalWebOrigin,
        config,
        transitionOrigin,
      )
    : new URL(`/invite/${token}`, canonicalWebOrigin).toString();
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type WebAliasAdmissionPrisma = Pick<
  PrismaClient,
  "spaceMember" | "invitation" | "$queryRaw"
>;

export type WebAliasSpaceChoice =
  | { spaceId: string }
  | { spaceId: null; membership: "none" | "denied" };

/**
 * Picks the Space a restricted-web session may use.
 * A secondary alias stays on the designated Space.
 * The canonical apex keeps every live Space whose `pilotCanEnterSpace` outcome is allowed.
 * The designated Space is the default only when it is one of those; otherwise the default is
 * the lexicographically first enterable Space id, so row order cannot change the result.
 * A requested Space the account may not enter is refused.
 * `membership: "none"` means there is no live Space membership (a designated invitation may still admit).
 * `membership: "denied"` means a membership exists and none of the candidate Spaces may be entered.
 */
export async function selectWebAliasSpace(
  prisma: WebAliasAdmissionPrisma,
  userId: string,
  config: WebAliasAccessConfig,
  requestedSpaceId: string | null | undefined,
  canEnterSpace?: (actor: { userId: string; spaceId: string }) => Promise<boolean>,
): Promise<WebAliasSpaceChoice> {
  const canonical = config.isCanonicalOrigin === true;
  if (!canonical && requestedSpaceId && requestedSpaceId !== config.spaceId) {
    return { spaceId: null, membership: "denied" };
  }

  const rows = canonical
    ? await prisma.spaceMember.findMany({
        where: { userId, space: { deletingAt: null } },
        select: { spaceId: true },
      })
    : [
        await prisma.spaceMember.findFirst({
          where: {
            userId,
            spaceId: config.spaceId,
            organizationId: config.organizationId,
            space: { deletingAt: null },
          },
          select: { spaceId: true },
        }),
      ].filter((row) => row !== null);

  if (rows.length === 0) return { spaceId: null, membership: "none" };

  const canEnter =
    canEnterSpace ??
    ((actor: { userId: string; spaceId: string }) =>
      pilotEnabled() ? pilotCanEnterSpace(prisma as PrismaClient, actor) : Promise.resolve(true));
  const enterable: string[] = [];
  for (const spaceId of [...new Set(rows.map((row) => row.spaceId))].sort()) {
    if (await canEnter({ userId, spaceId: canonical ? spaceId : config.spaceId })) {
      enterable.push(canonical ? spaceId : config.spaceId);
    }
  }
  const unique = [...new Set(enterable)].sort();
  if (!canonical) {
    return unique.includes(config.spaceId)
      ? { spaceId: config.spaceId }
      : { spaceId: null, membership: "denied" };
  }
  if (requestedSpaceId) {
    return unique.includes(requestedSpaceId)
      ? { spaceId: requestedSpaceId }
      : { spaceId: null, membership: "denied" };
  }
  if (unique.includes(config.spaceId)) return { spaceId: config.spaceId };
  const fallback = unique[0];
  return fallback ? { spaceId: fallback } : { spaceId: null, membership: "denied" };
}

/**
 * Checks whether an account may create or continue a session on the restricted web alias.
 * Admits only explicitly listed user IDs who either:
 * 1. Hold a live Space membership that passes `pilotCanEnterSpace` when enabled
 *    (the designated Space on a secondary alias; any of their Spaces on the canonical apex), OR
 * 2. Hold a pending, unexpired invitation to the designated Organization matching their verified email.
 *
 * Organization membership alone never grants admission, so revoking Space membership
 * immediately blocks re-entry, `get-session`, and session renewal. A pending invitation
 * to any other organization does not admit on the apex. Memberships that all fail
 * `pilotCanEnterSpace` do not fall through to that invitation.
 */
export async function hasWebAliasAdmission(
  prisma: WebAliasAdmissionPrisma,
  user: { id: string; email: string; emailVerified?: boolean | null },
  config: WebAliasAccessConfig,
  options: {
    now?: () => Date;
    canEnterSpace?: (actor: { userId: string; spaceId: string }) => Promise<boolean>;
  } = {},
): Promise<boolean> {
  if (!config.allowedUserIds.has(user.id)) return false;

  const choice = await selectWebAliasSpace(prisma, user.id, config, null, options.canEnterSpace);
  if (choice.spaceId !== null) return true;
  if (choice.membership === "denied") return false;

  if (!user.emailVerified) return false;
  const now = options.now ?? (() => new Date());
  const pendingInvite = await prisma.invitation.findFirst({
    where: {
      organizationId: config.organizationId,
      email: normalizeEmail(user.email),
      status: "pending",
      expiresAt: { gt: now() },
      organization: LIVE_ORGANIZATION,
    },
    select: { id: true },
  });
  return pendingInvite !== null;
}

export type WebAliasInvitationPrisma = Pick<
  PrismaClient,
  "invitation" | "user" | "member" | "space" | "spaceMember" | "$transaction" | "$queryRaw"
>;

async function findAliasInvitation(
  db: Pick<PrismaClient, "invitation" | "user">,
  input: {
    invitationId: string;
    userId: string;
    config: WebAliasAccessConfig;
    now: () => Date;
  },
) {
  if (!input.config.allowedUserIds.has(input.userId)) {
    throw new ClientError("FORBIDDEN", "This account cannot use this invitation on this address.");
  }
  const invitation = await db.invitation.findFirst({
    where: {
      id: input.invitationId,
      organizationId: input.config.organizationId,
      status: "pending",
      expiresAt: { gt: input.now() },
      organization: LIVE_ORGANIZATION,
    },
    select: {
      id: true,
      organizationId: true,
      email: true,
      role: true,
      organization: { select: { name: true } },
      user: { select: { name: true } },
    },
  });
  if (!invitation) throw new OrganizationInvitationNotFoundError();
  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: { email: true, emailVerified: true },
  });
  if (!user || normalizeEmail(user.email) !== normalizeEmail(invitation.email)) {
    throw new OrganizationInvitationEmailError();
  }
  if (!user.emailVerified) {
    throw new OrganizationInvitationEmailError(true);
  }
  return invitation;
}

export async function previewWebAliasOrganizationInvitation(
  prisma: Pick<PrismaClient, "invitation" | "user">,
  input: {
    invitationId: string;
    userId: string;
    config: WebAliasAccessConfig;
    now?: () => Date;
  },
): Promise<{ organizationName: string; inviterName: string }> {
  const invitation = await findAliasInvitation(prisma, {
    ...input,
    now: input.now ?? (() => new Date()),
  });
  return {
    organizationName: invitation.organization.name,
    inviterName: invitation.user.name,
  };
}

/**
 * Accepts a nominated invitation on the restricted web alias.
 * Enforces account allowlist, verified email, recipient match, designated organization,
 * active designated Space, expiry, and single-use claim. In the same transaction,
 * adds the organization membership (without creating a personal Space or inheriting
 * the default Space) and assigns the `member` role on the designated Space alone
 * if not already a member.
 */
export async function acceptWebAliasOrganizationInvitation(
  prisma: WebAliasInvitationPrisma,
  input: {
    invitationId: string;
    userId: string;
    config: WebAliasAccessConfig;
    now?: () => Date;
    canEnterSpace?: (actor: { userId: string; spaceId: string }) => Promise<boolean>;
  },
): Promise<{
  organizationId: string;
  spaceId: string | null;
  awaitingSpaceAccess: boolean;
  enrolledSpaceIds: string[];
  spaceMemberCreated: boolean;
}> {
  const now = input.now ?? (() => new Date());
  const canEnter =
    input.canEnterSpace ??
    ((actor: { userId: string; spaceId: string }) =>
      pilotEnabled() ? pilotCanEnterSpace(prisma as PrismaClient, actor) : Promise.resolve(true));

  const { organizationId, spaceMemberCreated } = await prisma.$transaction(async (tx) => {
    const invitation = await findAliasInvitation(tx, { ...input, now });
    const activeSpace = await tx.space.findFirst({
      where: {
        id: input.config.spaceId,
        organizationId: input.config.organizationId,
        deletingAt: null,
        pausedAt: null,
      },
      select: { id: true },
    });
    if (!activeSpace) throw new OrganizationInvitationNotFoundError();

    const claimed = await tx.invitation.updateMany({
      where: {
        id: invitation.id,
        organizationId: input.config.organizationId,
        status: "pending",
        expiresAt: { gt: now() },
      },
      data: { status: "accepted" },
    });
    if (claimed.count !== 1) throw new OrganizationInvitationNotFoundError();

    const role = invitation.role === "admin" ? "admin" : "member";
    const existing = await tx.member.findUnique({
      where: {
        organizationId_userId: {
          organizationId: input.config.organizationId,
          userId: input.userId,
        },
      },
      select: { id: true, role: true },
    });
    if (existing) {
      if (existing.role === GUEST_ROLE) {
        await tx.member.update({ where: { id: existing.id }, data: { role } });
      }
    } else {
      const memberId = randomUUID();
      await tx.member.create({
        data: {
          id: memberId,
          organizationId: input.config.organizationId,
          userId: input.userId,
          role,
          createdAt: now(),
        },
      });
      // Remove any row inserted by the default-space member trigger so the invitee
      // never inherits the owner's default Space.
      await tx.spaceMember.deleteMany({
        where: { id: `default-space-member:${memberId}`, userId: input.userId },
      });
    }

    const existingSpaceMember = await tx.spaceMember.findFirst({
      where: {
        userId: input.userId,
        spaceId: input.config.spaceId,
        organizationId: input.config.organizationId,
      },
      select: { id: true },
    });
    let created = false;
    if (!existingSpaceMember) {
      await tx.spaceMember.create({
        data: {
          id: randomUUID(),
          organizationId: input.config.organizationId,
          spaceId: input.config.spaceId,
          userId: input.userId,
          role: "member",
          createdAt: now(),
        },
      });
      created = true;
    }

    return { organizationId: invitation.organizationId, spaceMemberCreated: created };
  });

  if (await canEnter({ userId: input.userId, spaceId: input.config.spaceId })) {
    return {
      organizationId,
      spaceId: input.config.spaceId,
      awaitingSpaceAccess: false,
      enrolledSpaceIds: [input.config.spaceId],
      spaceMemberCreated,
    };
  }

  return {
    organizationId,
    spaceId: null,
    awaitingSpaceAccess: true,
    enrolledSpaceIds: [],
    spaceMemberCreated,
  };
}
