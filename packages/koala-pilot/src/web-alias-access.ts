import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { AuthCapabilities } from "@rakazo/contracts";
import { BOT_AVATAR_FILE_PATH, CHAT_QUEUE_PATH } from "@rakazo/contracts";
import { ClientError, isRecord } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  GUEST_ROLE,
  OrganizationInvitationEmailError,
  OrganizationInvitationNotFoundError,
} from "@rakazo/db";
import { pilotCanEnterSpace } from "./data-levels.js";
import { pilotEnabled } from "./runtime.js";

export interface WebAliasAccessConfig {
  /** Normalized public origin of the restricted web alias, e.g. `https://alias.example.test`. */
  origin: string;
  /** Lowercased `host` (`hostname[:port]` without default port), e.g. `alias.example.test`. */
  host: string;
  /** Designated organization ID reachable on this alias. */
  organizationId: string;
  /** Designated Space ID reachable on this alias. */
  spaceId: string;
  /** Account IDs explicitly admitted to sign in and use this alias. */
  allowedUserIds: ReadonlySet<string>;
}

const aliasScope = new AsyncLocalStorage<WebAliasAccessConfig | null>();

export function runWithWebAliasAccess<T>(
  config: WebAliasAccessConfig | null,
  fn: () => T,
): T {
  return aliasScope.run(config, fn);
}

export function currentWebAliasAccess(): WebAliasAccessConfig | null {
  return aliasScope.getStore() ?? null;
}

/**
 * Loads the optional restricted web-alias binding from environment variables.
 * Returns `null` when none of the `KOALA_WEB_ALIAS_*` variables are set.
 * Throws if partially or invalidly configured so a misconfiguration fails closed.
 */
export function loadWebAliasAccessConfig(
  source: NodeJS.ProcessEnv = process.env,
): WebAliasAccessConfig | null {
  const rawOrigin = source.KOALA_WEB_ALIAS_ORIGIN?.trim() ?? "";
  const organizationId = source.KOALA_WEB_ALIAS_ORGANIZATION_ID?.trim() ?? "";
  const spaceId = source.KOALA_WEB_ALIAS_SPACE_ID?.trim() ?? "";
  const rawUsers = source.KOALA_WEB_ALIAS_ALLOWED_USER_IDS?.trim() ?? "";

  if (!rawOrigin && !organizationId && !spaceId && !rawUsers) return null;

  if (!rawOrigin || !organizationId || !spaceId || !rawUsers) {
    throw new Error(
      "KOALA_WEB_ALIAS_ORIGIN, KOALA_WEB_ALIAS_ORGANIZATION_ID, KOALA_WEB_ALIAS_SPACE_ID, and KOALA_WEB_ALIAS_ALLOWED_USER_IDS must all be set together",
    );
  }

  const parsed = URL.parse(rawOrigin);
  if (
    !parsed ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("KOALA_WEB_ALIAS_ORIGIN must be an HTTP(S) origin without path or credentials");
  }

  const allowedUserIds = new Set(
    rawUsers
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
  if (allowedUserIds.size === 0) {
    throw new Error("KOALA_WEB_ALIAS_ALLOWED_USER_IDS must list at least one user id");
  }

  return {
    origin: parsed.origin,
    host: parsed.host.toLowerCase(),
    organizationId,
    spaceId,
    allowedUserIds,
  };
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

type HeaderReader = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderReader, name: string): string | null {
  if (typeof (headers as { get?: unknown }).get === "function") {
    return (headers as { get(n: string): string | null }).get(name);
  }
  const value = (headers as Record<string, string | string[] | undefined>)[name.toLowerCase()];
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "string" ? value : null;
}

/**
 * Determines whether a request targets the configured restricted web alias.
 * Checks `Host` and `Origin` unconditionally, and `X-Forwarded-Host` when the
 * connection came from a trusted reverse proxy. Fail-closed: if any trusted
 * host indicator matches the alias, the request is treated as alias-scoped.
 */
export function isWebAliasRequest(
  headers: HeaderReader,
  config: WebAliasAccessConfig | null,
  options: { trustedProxy: boolean },
): boolean {
  if (!config) return false;
  if (normalizeHostHeader(readHeader(headers, "host")) === config.host) return true;
  const origin = readHeader(headers, "origin");
  if (origin) {
    const parsed = URL.parse(origin);
    if (parsed && (parsed.origin === config.origin || parsed.host.toLowerCase() === config.host)) {
      return true;
    }
  }
  if (options.trustedProxy) {
    const forwardedHost = readHeader(headers, "x-forwarded-host");
    if (forwardedHost) {
      for (const entry of forwardedHost.split(",")) {
        if (normalizeHostHeader(entry) === config.host) return true;
      }
    }
  }
  return false;
}

const ALLOWED_ALIAS_AUTH_PATHS = new Set(["/sign-in/email", "/get-session", "/sign-out"]);

export function isWebAliasAuthPathAllowed(path: string): boolean {
  return ALLOWED_ALIAS_AUTH_PATHS.has(path);
}

/**
 * Default-deny HTTP surface check for the restricted web alias.
 * Only web email/password auth, RPC, and verified Space-bound direct resources pass.
 */
export function isWebAliasHttpPathAllowed(method: string, pathname: string): boolean {
  const upper = method.toUpperCase();
  if (upper === "OPTIONS") return true;
  if (upper === "GET" && pathname === "/api/auth/capabilities") return true;
  if (pathname.startsWith("/api/auth/")) {
    const sub = pathname.slice("/api/auth".length);
    if (upper === "POST" && (sub === "/sign-in/email" || sub === "/sign-out")) return true;
    if (upper === "GET" && sub === "/get-session") return true;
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
  if (pathname === CHAT_QUEUE_PATH || pathname.startsWith(`${CHAT_QUEUE_PATH}/`)) {
    return upper === "GET" || upper === "POST";
  }
  return false;
}

const PENDING_INVITE_PROCEDURES = new Set([
  "organizations/invitations/preview",
  "organizations/invitations/accept",
]);

/** Procedures refused on the alias because they cross Spaces/Orgs or expose excluded surfaces. */
const DENIED_ALIAS_RPC_PREFIXES = [
  "apiKeys/",
  "billing/",
  "cloudComputers/",
  "devices/",
  "export/",
  "mail/",
  "messaging/",
  "organizations/vault/",
  "phoneCalls/",
  "spaces/invites/",
] as const;

const DENIED_ALIAS_RPC_EXACT = new Set([
  "account/auditLog",
  "account/securityEvents",
  "bots/accountVaultTargets",
  "notifications/registerCallPush",
  "notifications/registerDesktopPush",
  "notifications/registerPush",
  "notifications/followWorkActivity",
  "notifications/registerWorkActivityStarts",
  "notifications/subscribeCalls",
  "notifications/declineIncomingCall",
  "organizations/create",
  "organizations/integrations",
  "organizations/members/addAllowedDomain",
  "organizations/members/list",
  "organizations/members/remove",
  "organizations/members/removeAllowedDomain",
  "organizations/members/setRole",
  "organizations/invitations/cancel",
  "organizations/invitations/create",
  "organizations/remove",
  "organizations/rename",
  "organizations/setPolicy",
  "pages/setVisibility",
  "releaseFreshness",
  "spaces/create",
  "spaces/members/leave",
  "spaces/remove",
  "spaces/rename",
  "usage/limits",
]);

export function isWebAliasPendingInviteProcedure(procedure: string): boolean {
  return PENDING_INVITE_PROCEDURES.has(procedure);
}

export function isWebAliasRpcProcedureAllowed(
  procedure: string,
  mode: "member" | "pending-invite",
): boolean {
  if (mode === "pending-invite") return PENDING_INVITE_PROCEDURES.has(procedure);
  if (DENIED_ALIAS_RPC_EXACT.has(procedure)) return false;
  for (const prefix of DENIED_ALIAS_RPC_PREFIXES) {
    if (procedure.startsWith(prefix)) return false;
  }
  return true;
}

/**
 * Recursively rejects any RPC input parameter naming a Space or Organization
 * other than the alias's designated target.
 */
export function assertWebAliasRpcInputAllowed(
  input: unknown,
  config: WebAliasAccessConfig,
): void {
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      if (key === "spaceId" && typeof entry === "string" && entry.length > 0 && entry !== config.spaceId) {
        throw new ClientError("FORBIDDEN", "This Space is not available on this address.");
      }
      if (key === "organizationId" && typeof entry === "string" && entry.length > 0 && entry !== config.organizationId) {
        throw new ClientError("FORBIDDEN", "This organization is not available on this address.");
      }
      if (key === "spaceIds" && Array.isArray(entry)) {
        for (const id of entry) {
          if (typeof id === "string" && id.length > 0 && id !== config.spaceId) {
            throw new ClientError("FORBIDDEN", "This Space is not available on this address.");
          }
        }
      }
      if (isRecord(entry) || Array.isArray(entry)) visit(entry, depth + 1);
    }
  };
  visit(input, 0);
}

/** Restricts `/api/auth/capabilities` on the alias to web email/password sign-in only. */
export function webAliasAuthCapabilities(capabilities: AuthCapabilities): AuthCapabilities {
  return {
    ...capabilities,
    sso: null,
    providers: [],
    passwordReset: false,
    resetUrl: null,
    emailCode: false,
    registrationOpen: false,
    firstAccountSetup: undefined,
    passkeyRpId: null,
    nativePasskeys: false,
    passkeySignInUrl: null,
    demoAccount: null,
  };
}

/**
 * Uses the configured alias origin for invitations to the reserved organization,
 * keeping the canonical `webOrigin` as default for every other organization.
 */
export function webAliasInvitationUrl(
  organizationId: string,
  invitationId: string,
  canonicalWebOrigin: string,
  config: WebAliasAccessConfig | null = loadWebAliasAccessConfig(),
): string {
  const base =
    config && organizationId === config.organizationId ? config.origin : canonicalWebOrigin;
  return new URL(`/join/${invitationId}`, base).toString();
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type WebAliasAdmissionPrisma = Pick<
  PrismaClient,
  "spaceMember" | "member" | "invitation"
>;

/**
 * Checks whether an account may create a session on the restricted web alias.
 * Admits only explicitly listed user IDs who either already belong to the designated
 * Space/Organization or hold a pending, unexpired invitation for the designated
 * Organization matching their verified email.
 */
export async function hasWebAliasAdmission(
  prisma: WebAliasAdmissionPrisma,
  user: { id: string; email: string; emailVerified?: boolean | null },
  config: WebAliasAccessConfig,
  now: () => Date = () => new Date(),
): Promise<boolean> {
  if (!config.allowedUserIds.has(user.id)) return false;

  const spaceMembership = await prisma.spaceMember.findFirst({
    where: {
      userId: user.id,
      spaceId: config.spaceId,
      organizationId: config.organizationId,
      space: { deletingAt: null },
    },
    select: { id: true },
  });
  if (spaceMembership) return true;

  const orgMembership = await prisma.member.findUnique({
    where: {
      organizationId_userId: { organizationId: config.organizationId, userId: user.id },
    },
    select: { role: true },
  });
  if (orgMembership && orgMembership.role !== GUEST_ROLE) return true;

  if (!user.emailVerified) return false;
  const pendingInvite = await prisma.invitation.findFirst({
    where: {
      organizationId: config.organizationId,
      email: normalizeEmail(user.email),
      status: "pending",
      expiresAt: { gt: now() },
      organization: { deletingAt: null },
    },
    select: { id: true },
  });
  return pendingInvite !== null;
}

export type WebAliasInvitationPrisma = Pick<
  PrismaClient,
  "invitation" | "user" | "member" | "spaceMember" | "$transaction" | "$queryRaw"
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
      organization: { deletingAt: null },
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
 * expiry, and single-use claim. Never creates a personal Space or enrolls in other Spaces.
 * Routes to the designated Space if already a member, otherwise signals awaiting access.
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
}> {
  const now = input.now ?? (() => new Date());
  const canEnter =
    input.canEnterSpace ??
    ((actor: { userId: string; spaceId: string }) =>
      pilotEnabled()
        ? pilotCanEnterSpace(prisma as PrismaClient, actor)
        : Promise.resolve(true));

  const organizationId = await prisma.$transaction(async (tx) => {
    const invitation = await findAliasInvitation(tx, { ...input, now });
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
    return invitation.organizationId;
  });

  const designatedMembership = await prisma.spaceMember.findFirst({
    where: {
      userId: input.userId,
      spaceId: input.config.spaceId,
      organizationId: input.config.organizationId,
      space: { deletingAt: null },
    },
    select: { spaceId: true },
  });

  if (
    designatedMembership &&
    (await canEnter({ userId: input.userId, spaceId: input.config.spaceId }))
  ) {
    return {
      organizationId,
      spaceId: input.config.spaceId,
      awaitingSpaceAccess: false,
      enrolledSpaceIds: [input.config.spaceId],
    };
  }

  return {
    organizationId,
    spaceId: null,
    awaitingSpaceAccess: true,
    enrolledSpaceIds: [],
  };
}
