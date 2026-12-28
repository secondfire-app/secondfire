import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { TransactionalEmailProvider } from "@secondfire/adapter-kit";
import { IDENTITY_CONFIRMATION_REQUIRED } from "@secondfire/contracts";
import { isMessagingEmail } from "@secondfire/core";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { sessionForAuthHook } from "./account-security.js";
import type { EmailLocaleOf } from "./email.js";
import { hasRecentIdentityConfirmation } from "./identity-confirmation.js";
import { emailChangeVerificationEmail } from "./secondfire-email-change-email.js";

const DEFAULT_CALLBACK_PATH = "/app?settings=general";
const DEFAULT_RESET_PASSWORD_PATH = "/reset-password";
const TOKEN_MARKER_PREFIX = "koala-email-change:";
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_LENGTH = 64;
const EMAIL_LOCAL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function hasControlOrWhitespace(value: string): boolean {
  if (/\s/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Opt-in activation: requires both the explicit flag and a configured email transport. */
export function isEmailChangeEnabled(env: {
  email?: TransactionalEmailProvider;
  emailChangeEnabled?: boolean;
}): boolean {
  return Boolean(env.email && env.emailChangeEnabled === true);
}

/** Stable hashed identifier for single-use tracking of change-email verification JWTs. */
function emailChangeTokenMarkerId(token: string): string {
  const digest = createHash("sha256").update(token).digest("hex");
  return `${TOKEN_MARKER_PREFIX}${digest}`;
}

/**
 * Validates and normalizes an account callback/redirect URL to the canonical web origin only.
 * Rejects external origins, foreign/transition origins, protocol-relative URLs, backslashes,
 * credentials, control characters, and non-HTTP(S) schemes.
 */
function resolveCanonicalAccountCallbackUrl(
  raw: unknown,
  webOrigin: string,
  defaultPath: string = DEFAULT_CALLBACK_PATH,
): string | null {
  const canonical = URL.parse(webOrigin);
  if (!canonical || (canonical.protocol !== "http:" && canonical.protocol !== "https:")) {
    return null;
  }
  if (raw === undefined || raw === "") {
    return new URL(defaultPath, canonical.origin).href;
  }
  if (typeof raw !== "string") return null;
  if (hasControlOrWhitespace(raw) || raw.includes("\\")) return null;

  if (raw.startsWith("/")) {
    if (raw.startsWith("//")) return null;
    const resolved = URL.parse(raw, canonical.origin);
    if (!resolved || resolved.origin !== canonical.origin) return null;
    if (resolved.username || resolved.password) return null;
    return resolved.href;
  }

  const parsed = URL.parse(raw);
  if (!parsed) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.origin !== canonical.origin) return null;
  return parsed.href;
}

type EmailDestinationValidation =
  | { ok: true; email: string }
  | { ok: false; code: "INVALID_EMAIL" | "EMAIL_NOT_AVAILABLE" | "SAME_EMAIL"; message: string };

/** Validates a destination address for an account email change. */
function validateEmailChangeDestination(
  raw: unknown,
  currentEmail?: string,
): EmailDestinationValidation {
  if (typeof raw !== "string") {
    return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address" };
  }
  if (raw.length === 0 || raw.length > MAX_EMAIL_LENGTH || hasControlOrWhitespace(raw)) {
    return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address" };
  }
  const at = raw.indexOf("@");
  if (at <= 0 || at !== raw.lastIndexOf("@")) {
    return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address" };
  }
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  if (
    local.length > MAX_LOCAL_LENGTH ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address" };
  }
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => !DOMAIN_LABEL_RE.test(label))) {
    return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address" };
  }
  const normalized = raw.toLowerCase();
  if (isMessagingEmail(normalized)) {
    return { ok: false, code: "EMAIL_NOT_AVAILABLE", message: "Email is not available" };
  }
  if (currentEmail && normalized === currentEmail.toLowerCase()) {
    return {
      ok: false,
      code: "SAME_EMAIL",
      message: "New email must be different from your current email",
    };
  }
  return { ok: true, email: normalized };
}

type ChangeEmailJwtPayload = {
  email: string;
  updateTo: string;
  requestType: "change-email-verification";
  userId: string;
  exp?: number;
};

function verifyHs256Jwt(
  token: string,
  secret: string,
):
  | { status: "valid"; payload: Record<string, unknown> }
  | { status: "expired"; payload: Record<string, unknown> }
  | { status: "invalid" } {
  const parts = token.split(".");
  if (parts.length !== 3) return { status: "invalid" };
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { status: "invalid" };
  }
  if (
    !header ||
    typeof header !== "object" ||
    (header as { alg?: unknown }).alg !== "HS256" ||
    !payload ||
    typeof payload !== "object"
  ) {
    return { status: "invalid" };
  }
  const expectedSig = createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest();
  const actualSig = Buffer.from(sigB64, "base64url");
  if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
    return { status: "invalid" };
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.exp === "number" && record.exp * 1000 <= Date.now()) {
    return { status: "expired", payload: record };
  }
  return { status: "valid", payload: record };
}

function parseChangeEmailPayload(payload: unknown): ChangeEmailJwtPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.requestType !== "change-email-verification") return null;
  if (
    typeof record.email !== "string" ||
    typeof record.updateTo !== "string" ||
    typeof record.userId !== "string" ||
    !record.userId
  ) {
    return null;
  }
  return {
    email: record.email.toLowerCase(),
    updateTo: record.updateTo.toLowerCase(),
    requestType: "change-email-verification",
    userId: record.userId,
    exp: typeof record.exp === "number" ? record.exp : undefined,
  };
}

function markerValue(userId: string, currentEmail: string, newEmail: string): string {
  return `${userId}:${currentEmail.toLowerCase()}:${newEmail.toLowerCase()}`;
}

function appendErrorQuery(callbackUrl: string, code: string): string {
  const url = new URL(callbackUrl);
  url.searchParams.set("error", code);
  return url.href;
}

function isDeactivatedUser(user: object): boolean {
  return "deactivatedAt" in user && Boolean((user as { deactivatedAt?: unknown }).deactivatedAt);
}

/**
 * Rewrites only the origin of a Better Auth emailed link when serving a validated
 * transition entry (`transitionOrigin` from server configuration), keeping path and query intact.
 */
export function rewriteSecondfireTransitionAuthUrl(
  url: string,
  transitionOrigin?: string | null,
): string {
  if (!transitionOrigin) return url;
  const parsed = URL.parse(url);
  const target = URL.parse(transitionOrigin);
  if (!parsed || !target || (target.protocol !== "http:" && target.protocol !== "https:")) {
    return url;
  }
  return new URL(`${parsed.pathname}${parsed.search}`, target.origin).href;
}

/**
 * Intercepts `sendVerificationEmail` for `change-email-verification` tokens:
 * records a single-use verification marker, ensures the callback URL targets the active
 * validated origin (canonical or transition), and sends the dedicated email-change
 * verification template to the new address.
 * Returns `false` for non-change-email verification messages so upstream signup verification runs untouched.
 */
export async function sendSecondfireEmailChangeVerification({
  secret,
  webOrigin,
  transitionOrigin,
  email,
  token,
  url,
  user,
  request,
  emailLocaleOf,
  getAdapter,
}: {
  secret: string;
  webOrigin: string;
  transitionOrigin?: string | null;
  email: TransactionalEmailProvider;
  token: string;
  url: string;
  user: { id: string; email: string };
  request?: Request;
  emailLocaleOf: EmailLocaleOf;
  getAdapter: () => Promise<{
    createVerificationValue(data: {
      identifier: string;
      value: string;
      expiresAt: Date;
    }): Promise<unknown>;
  }>;
}): Promise<boolean> {
  const verified = verifyHs256Jwt(token, secret);
  if (verified.status !== "valid") return false;
  const payload = parseChangeEmailPayload(verified.payload);
  if (!payload) return false;

  const targetOrigin = transitionOrigin ?? webOrigin;
  const verificationUrl = new URL(rewriteSecondfireTransitionAuthUrl(url, transitionOrigin));
  const safeCallback =
    resolveCanonicalAccountCallbackUrl(
      verificationUrl.searchParams.get("callbackURL") ?? undefined,
      targetOrigin,
      DEFAULT_CALLBACK_PATH,
    ) ?? new URL(DEFAULT_CALLBACK_PATH, new URL(targetOrigin).origin).href;
  verificationUrl.searchParams.set("callbackURL", safeCallback);

  const expiresAt = payload.exp ? new Date(payload.exp * 1000) : new Date(Date.now() + 3600 * 1000);
  const adapter = await getAdapter();
  await adapter.createVerificationValue({
    identifier: emailChangeTokenMarkerId(token),
    value: markerValue(payload.userId, payload.email, payload.updateTo),
    expiresAt,
  });

  const locale = await emailLocaleOf({ id: user.id }, request?.headers);
  await email.send(await emailChangeVerificationEmail(user.email, verificationUrl.href, locale));
  return true;
}

type EmailChangeWebAliasScope = {
  origin: string;
  host: string;
  organizationId: string;
  spaceId: string;
  allowedUserIds: ReadonlySet<string>;
  isCanonicalOrigin?: boolean;
};

type EmailChangeWebAliasPolicy = {
  current(): EmailChangeWebAliasScope | null;
  currentTransitionOrigin?: () => string | null;
  isUserAdmitted?: (
    user: { id: string; email: string; emailVerified?: boolean | null },
    config: EmailChangeWebAliasScope,
  ) => Promise<boolean>;
};

async function isAdmittedOnCanonicalScope(
  user: { id: string; email: string; emailVerified?: boolean | null },
  scope: EmailChangeWebAliasScope,
  policy: EmailChangeWebAliasPolicy | undefined,
): Promise<boolean> {
  if (!scope.allowedUserIds.has(user.id)) return false;
  if (policy?.isUserAdmitted) {
    return policy.isUserAdmitted(user, scope);
  }
  return true;
}

/**
 * Better Auth plugin enforcing server-side policy for account email change and canonical password recovery:
 * - Opt-in activation for email change (disabled unless flag + email transport are configured)
 * - Canonical origin only (refused on secondary web alias and foreign callback URLs; admitted on
 *   canonical restricted origin only for allowed/admitted identities)
 * - Server-side recent identity confirmation (`hasRecentIdentityConfirmation`)
 * - Destination validation, TOCTOU collision check, wrong-session protection, and single-use anti-replay
 * - Canonical-only password recovery restricted to admitted identities with strict canonical `redirectTo`/`callbackURL`
 */
export function secondfireEmailChange({
  enabled,
  secret,
  webOrigin,
  webAliasAccess,
}: {
  enabled: boolean;
  secret: string;
  webOrigin: string;
  webAliasAccess?: EmailChangeWebAliasPolicy;
}): BetterAuthPlugin {
  return {
    id: "koala-email-change",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/change-email",
          handler: createAuthMiddleware(async (ctx) => {
            if (!enabled) {
              throw new APIError("BAD_REQUEST", {
                code: "CHANGE_EMAIL_DISABLED",
                message: "Change email is disabled",
              });
            }
            const activeAlias = webAliasAccess?.current() ?? null;
            if (activeAlias && !activeAlias.isCanonicalOrigin) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                message: "This operation is not available on this address.",
              });
            }
            const session = await sessionForAuthHook(ctx);
            if (!session) {
              throw new APIError("UNAUTHORIZED", { message: "Unauthorized" });
            }
            if (isDeactivatedUser(session.user)) {
              throw new APIError("FORBIDDEN", {
                code: "ACCOUNT_DEACTIVATED",
                message: "This account is deactivated",
              });
            }
            if (
              activeAlias?.isCanonicalOrigin &&
              !(await isAdmittedOnCanonicalScope(session.user, activeAlias, webAliasAccess))
            ) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ACCOUNT_FORBIDDEN",
                message: "This account cannot use this operation on this address.",
              });
            }

            const transitionOrigin = activeAlias
              ? null
              : (webAliasAccess?.currentTransitionOrigin?.() ?? null);
            const targetOrigin = transitionOrigin ?? webOrigin;
            const body = (ctx.body ?? {}) as { newEmail?: unknown; callbackURL?: unknown };
            const safeCallback = resolveCanonicalAccountCallbackUrl(
              body.callbackURL,
              targetOrigin,
              DEFAULT_CALLBACK_PATH,
            );
            if (!safeCallback) {
              throw new APIError("FORBIDDEN", {
                code: "INVALID_CALLBACK_URL",
                message: "Invalid callbackURL",
              });
            }

            const destination = validateEmailChangeDestination(body.newEmail, session.user.email);
            if (!destination.ok) {
              throw new APIError("BAD_REQUEST", {
                code: destination.code,
                message: destination.message,
              });
            }

            const confirmed = await hasRecentIdentityConfirmation(ctx.context.internalAdapter, {
              sessionId: session.session.id,
              userId: session.user.id,
            });
            if (!confirmed) {
              throw new APIError("FORBIDDEN", {
                code: IDENTITY_CONFIRMATION_REQUIRED,
                message: "Confirm your identity before changing your email address.",
              });
            }

            return {
              context: {
                body: {
                  ...body,
                  newEmail: destination.email,
                  callbackURL: safeCallback,
                },
              },
            };
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/verify-email",
          handler: createAuthMiddleware(async (ctx) => {
            const activeAlias = webAliasAccess?.current() ?? null;
            if (activeAlias && !activeAlias.isCanonicalOrigin) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                message: "This operation is not available on this address.",
              });
            }

            const token = typeof ctx.query?.token === "string" ? ctx.query.token : "";
            if (!token) {
              if (activeAlias?.isCanonicalOrigin) {
                throw new APIError("FORBIDDEN", {
                  code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                  message: "This operation is not available on this address.",
                });
              }
              return;
            }

            const transitionOrigin = activeAlias
              ? null
              : (webAliasAccess?.currentTransitionOrigin?.() ?? null);
            const targetOrigin = transitionOrigin ?? webOrigin;
            const verified = verifyHs256Jwt(token, secret);
            if (verified.status === "expired") {
              const decoded = parseChangeEmailPayload(verified.payload);
              if (decoded && ctx.query?.callbackURL !== undefined) {
                const safe = resolveCanonicalAccountCallbackUrl(
                  ctx.query.callbackURL,
                  targetOrigin,
                  DEFAULT_CALLBACK_PATH,
                );
                if (!safe) {
                  throw new APIError("FORBIDDEN", {
                    code: "INVALID_CALLBACK_URL",
                    message: "Invalid callbackURL",
                  });
                }
              }
              if (activeAlias?.isCanonicalOrigin && !decoded) {
                throw new APIError("FORBIDDEN", {
                  code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                  message: "This operation is not available on this address.",
                });
              }
              return;
            }
            if (verified.status !== "valid") {
              if (activeAlias?.isCanonicalOrigin) {
                throw new APIError("FORBIDDEN", {
                  code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                  message: "This operation is not available on this address.",
                });
              }
              return;
            }
            const payload = parseChangeEmailPayload(verified.payload);
            if (!payload) {
              if (activeAlias?.isCanonicalOrigin) {
                throw new APIError("FORBIDDEN", {
                  code: "WEB_ALIAS_ROUTE_FORBIDDEN",
                  message: "This operation is not available on this address.",
                });
              }
              return;
            }

            if (!enabled) {
              throw new APIError("BAD_REQUEST", {
                code: "CHANGE_EMAIL_DISABLED",
                message: "Change email is disabled",
              });
            }

            const rawCallback = ctx.query?.callbackURL;
            const safeCallback =
              rawCallback !== undefined
                ? resolveCanonicalAccountCallbackUrl(
                    rawCallback,
                    targetOrigin,
                    DEFAULT_CALLBACK_PATH,
                  )
                : null;
            if (rawCallback !== undefined && !safeCallback) {
              throw new APIError("FORBIDDEN", {
                code: "INVALID_CALLBACK_URL",
                message: "Invalid callbackURL",
              });
            }

            const fail: (
              code: string,
              status?: "UNAUTHORIZED" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT",
            ) => never = (code, status = "UNAUTHORIZED") => {
              if (safeCallback) {
                throw ctx.redirect(appendErrorQuery(safeCallback, code));
              }
              throw new APIError(status, { code, message: code });
            };

            const destination = validateEmailChangeDestination(payload.updateTo, payload.email);
            if (!destination.ok) fail("INVALID_TOKEN", "BAD_REQUEST");

            const adapter = ctx.context.internalAdapter;
            const boundUser = await adapter.findUserById(payload.userId);
            if (!boundUser) fail("USER_NOT_FOUND", "UNAUTHORIZED");
            if (isDeactivatedUser(boundUser)) fail("ACCOUNT_DEACTIVATED", "FORBIDDEN");
            if (
              activeAlias?.isCanonicalOrigin &&
              !(await isAdmittedOnCanonicalScope(boundUser, activeAlias, webAliasAccess))
            ) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ACCOUNT_FORBIDDEN",
                message: "This account cannot use this operation on this address.",
              });
            }
            if (boundUser.email.toLowerCase() !== payload.email) {
              fail("INVALID_TOKEN", "UNAUTHORIZED");
            }

            // Refuse a different signed-in session without consuming the rightful user's token.
            const session = await sessionForAuthHook(ctx);
            if (session && session.user.id !== boundUser.id) {
              fail("INVALID_USER", "UNAUTHORIZED");
            }

            // Guard against TOCTOU collisions if another account claimed the address after request time.
            const existing = await adapter.findUserByEmail(payload.updateTo);
            if (existing && existing.user.id !== boundUser.id) {
              fail("EMAIL_ALREADY_EXISTS", "CONFLICT");
            }

            // Single-use anti-replay check: consume atomically so replay fails even if email reverts.
            const consumed = await adapter.consumeVerificationValue(
              emailChangeTokenMarkerId(token),
            );
            const expected = markerValue(boundUser.id, payload.email, payload.updateTo);
            if (
              !consumed ||
              consumed.expiresAt.getTime() <= Date.now() ||
              consumed.value !== expected
            ) {
              fail("INVALID_TOKEN", "UNAUTHORIZED");
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/request-password-reset",
          handler: createAuthMiddleware(async (ctx) => {
            const activeAlias = webAliasAccess?.current() ?? null;
            const transitionOrigin = activeAlias
              ? null
              : (webAliasAccess?.currentTransitionOrigin?.() ?? null);
            if (!activeAlias?.isCanonicalOrigin && !transitionOrigin) return;

            const targetOrigin = transitionOrigin ?? webOrigin;
            const body = (ctx.body ?? {}) as { email?: unknown; redirectTo?: unknown };
            const safeRedirect = resolveCanonicalAccountCallbackUrl(
              body.redirectTo,
              targetOrigin,
              DEFAULT_RESET_PASSWORD_PATH,
            );
            if (!safeRedirect) {
              throw new APIError("FORBIDDEN", {
                code: "INVALID_CALLBACK_URL",
                message: "Invalid redirectTo",
              });
            }

            if (activeAlias?.isCanonicalOrigin) {
              const rawEmail =
                typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
              if (!rawEmail) {
                return ctx.json({ status: true });
              }
              const found = await ctx.context.internalAdapter.findUserByEmail(rawEmail);
              if (
                !found ||
                isDeactivatedUser(found.user) ||
                !(await isAdmittedOnCanonicalScope(found.user, activeAlias, webAliasAccess))
              ) {
                // Generic reply without issuing a token or sending email for out-of-scope identities.
                return ctx.json({ status: true });
              }
              return {
                context: {
                  body: {
                    ...body,
                    email: rawEmail,
                    redirectTo: safeRedirect,
                  },
                },
              };
            }

            return {
              context: {
                body: {
                  ...body,
                  redirectTo: safeRedirect,
                },
              },
            };
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/reset-password/:token",
          handler: createAuthMiddleware(async (ctx) => {
            const activeAlias = webAliasAccess?.current() ?? null;
            const transitionOrigin = activeAlias
              ? null
              : (webAliasAccess?.currentTransitionOrigin?.() ?? null);
            if (!activeAlias?.isCanonicalOrigin && !transitionOrigin) return;

            const targetOrigin = transitionOrigin ?? webOrigin;
            const rawCallback = ctx.query?.callbackURL;
            if (rawCallback !== undefined) {
              const safe = resolveCanonicalAccountCallbackUrl(
                rawCallback,
                targetOrigin,
                DEFAULT_RESET_PASSWORD_PATH,
              );
              if (!safe) {
                throw new APIError("FORBIDDEN", {
                  code: "INVALID_CALLBACK_URL",
                  message: "Invalid callbackURL",
                });
              }
            }

            if (!activeAlias?.isCanonicalOrigin) return;

            const token = typeof ctx.params?.token === "string" ? ctx.params.token : "";
            if (!token) return;
            const adapter = ctx.context.internalAdapter;
            const record = await adapter.findVerificationValue(`reset-password:${token}`);
            if (!record || record.expiresAt <= new Date()) return;
            const user = await adapter.findUserById(record.value);
            if (
              !user ||
              isDeactivatedUser(user) ||
              !(await isAdmittedOnCanonicalScope(user, activeAlias, webAliasAccess))
            ) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ACCOUNT_FORBIDDEN",
                message: "This account cannot reset its password on this address.",
              });
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/reset-password",
          handler: createAuthMiddleware(async (ctx) => {
            const activeAlias = webAliasAccess?.current() ?? null;
            if (!activeAlias?.isCanonicalOrigin) return;

            const body = (ctx.body ?? {}) as { token?: unknown };
            const token = typeof body.token === "string" ? body.token : "";
            if (!token) return;
            const adapter = ctx.context.internalAdapter;
            const record = await adapter.findVerificationValue(`reset-password:${token}`);
            if (!record || record.expiresAt <= new Date()) return;
            const user = await adapter.findUserById(record.value);
            if (
              !user ||
              isDeactivatedUser(user) ||
              !(await isAdmittedOnCanonicalScope(user, activeAlias, webAliasAccess))
            ) {
              throw new APIError("FORBIDDEN", {
                code: "WEB_ALIAS_ACCOUNT_FORBIDDEN",
                message: "This account cannot reset its password on this address.",
              });
            }
          }),
        },
      ],
    },
  };
}
