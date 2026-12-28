import type {
  Actor,
  ComputerDefaultScope,
  ComputerDefaultSetting,
  ComputerMode,
} from "@secondfire/contracts";
import { ComputerModeSchema, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import { GUEST_ROLE, isOwnerRole } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import { lockOrganizationMembers, organizationRole } from "../spaces/organization-members.js";
import { resolveDefaultComputerMode } from "./computers.js";

type Scope = Pick<Actor, "userId" | "spaceId">;
type MembershipDb = Pick<PrismaClient, "spaceMember">;

async function storedModes(db: Pick<PrismaClient, "$queryRaw">, spaceId: string) {
  const [row] = await db.$queryRaw<{ space: string | null; organization: string | null }[]>`
    SELECT local.mode AS space, inherited.mode AS organization
    FROM spaces s
    LEFT JOIN secondfire_bot_computer_defaults local ON local.space_id = s.id
    LEFT JOIN secondfire_bot_computer_defaults inherited ON inherited.organization_id = s."organizationId"
    WHERE s.id = ${spaceId}
  `;
  return {
    space: row?.space == null ? null : ComputerModeSchema.parse(row.space),
    organization: row?.organization == null ? null : ComputerModeSchema.parse(row.organization),
  };
}

export async function newBotComputerMode(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<ComputerMode> {
  const modes = await storedModes(db, spaceId);
  return modes.space ?? modes.organization ?? resolveDefaultComputerMode();
}

async function computerDefaultMembership(db: MembershipDb, actor: Scope) {
  return db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: {
      organizationId: true,
      role: true,
      member: { select: { role: true, user: { select: { deactivatedAt: true } } } },
      space: { select: { deletingAt: true, pausedAt: true } },
    },
  });
}

type Membership = NonNullable<Awaited<ReturnType<typeof computerDefaultMembership>>>;

function canManageDefaults(
  membership: Membership | null,
  scope: ComputerDefaultScope,
): membership is Membership {
  if (
    !membership ||
    membership.space.deletingAt ||
    membership.space.pausedAt ||
    membership.member.user.deactivatedAt ||
    membership.member.role === GUEST_ROLE
  )
    return false;
  return (
    organizationRole(membership.member.role) !== "member" ||
    (scope === "space" && isOwnerRole(membership.role))
  );
}

async function view(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  scope: ComputerDefaultScope,
): Promise<ComputerDefaultSetting> {
  const modes = await storedModes(db, spaceId);
  return {
    mode: modes[scope],
    inheritedMode: (scope === "space" ? modes.organization : null) ?? resolveDefaultComputerMode(),
  };
}

export async function readComputerDefault(
  db: PrismaClient,
  actor: Scope,
  scope: ComputerDefaultScope,
) {
  const membership = await computerDefaultMembership(db, actor);
  return canManageDefaults(membership, scope) ? view(db, actor.spaceId, scope) : null;
}

class ComputerDefaultAccessError extends ClientError {
  constructor() {
    super("FORBIDDEN", "Only an owner or administrator can change this computer default.");
  }
}

export async function saveComputerDefault(
  db: PrismaClient,
  actor: Scope,
  scope: ComputerDefaultScope,
  mode: ComputerMode | null,
) {
  return runAsSystem("save a new bot computer default for an authorized member", () =>
    withTransactionRetry(() =>
      db.$transaction(async (tx) => {
        const key = { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } };
        const current = await tx.spaceMember.findUnique({
          where: key,
          select: { organizationId: true },
        });
        if (!current) throw new ComputerDefaultAccessError();
        await lockOrganizationMembers(tx, current.organizationId);
        await tx.$queryRaw`
          SELECT sm.id FROM space_members sm
          JOIN spaces s ON s.id = sm."spaceId"
          JOIN "user" u ON u.id = sm."userId"
          WHERE sm."spaceId" = ${actor.spaceId} AND sm."userId" = ${actor.userId}
          FOR SHARE OF sm, s, u
        `;
        const membership = await computerDefaultMembership(tx, actor);
        if (!canManageDefaults(membership, scope)) throw new ComputerDefaultAccessError();
        const setting = await view(tx, actor.spaceId, scope);
        if (mode !== setting.mode) {
          const key = scope === "organization" ? Prisma.sql`organization_id` : Prisma.sql`space_id`;
          const id = scope === "organization" ? membership.organizationId : actor.spaceId;
          if (mode === null) {
            await tx.$executeRaw`DELETE FROM secondfire_bot_computer_defaults WHERE ${key} = ${id}`;
          } else {
            await tx.$executeRaw`
              INSERT INTO secondfire_bot_computer_defaults (${key}, mode) VALUES (${id}, ${mode})
              ON CONFLICT (${key}) DO UPDATE SET mode = EXCLUDED.mode
            `;
          }
        }
        return {
          setting: { ...setting, mode },
          organizationId: membership.organizationId,
          changed: mode !== setting.mode,
        };
      }),
    ),
  );
}

class GuestComputerChoiceError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "Guests cannot change which computer a bot uses.",
      GUEST_COMPUTER_CHOICE_FORBIDDEN,
    );
  }
}

async function isGuestInSpace(db: MembershipDb, actor: Scope): Promise<boolean> {
  const membership = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: { member: { select: { role: true } } },
  });
  if (!membership) throw new IsolationError();
  return membership.member.role === GUEST_ROLE;
}

export async function assertCanChooseBotComputer(db: MembershipDb, actor: Scope): Promise<void> {
  if (await isGuestInSpace(db, actor)) throw new GuestComputerChoiceError();
}

// Older apps sent Team on import even for guests. All implicit creation paths
// let guests inherit the default, regardless of the input or source bot.
export async function computerModeUnlessGuest(
  db: MembershipDb,
  actor: Scope,
  mode: ComputerMode | undefined,
): Promise<ComputerMode | undefined> {
  return mode && !(await isGuestInSpace(db, actor)) ? mode : undefined;
}

export function computerModeForDuplicate(
  db: MembershipDb,
  actor: Scope,
  source: { scope: string } | null,
) {
  return computerModeUnlessGuest(db, actor, source?.scope === "dedicated" ? "dedicated" : "team");
}
