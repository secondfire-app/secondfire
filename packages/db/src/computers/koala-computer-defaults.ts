import type {
  Actor,
  ComputerDefaultScope,
  ComputerDefaultSetting,
  ComputerMode,
} from "@rakazo/contracts";
import { ComputerModeSchema, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { GUEST_ROLE, isOwnerRole } from "../billing/billing.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import { lockOrganizationMembers, organizationRole } from "../spaces/organization-members.js";
import { resolveDefaultComputerMode } from "./computers.js";

type Scope = Pick<Actor, "userId" | "spaceId">;
type MembershipDb = Pick<PrismaClient, "spaceMember">;

const defaultsSelect = {
  defaultBotComputerMode: true,
  organization: { select: { defaultBotComputerMode: true } },
} satisfies Prisma.SpaceSelect;

function storedMode(mode: string | null | undefined): ComputerMode | null {
  return mode == null ? null : ComputerModeSchema.parse(mode);
}

export async function newBotComputerMode(
  db: Pick<PrismaClient, "space">,
  spaceId: string,
): Promise<ComputerMode> {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: defaultsSelect });
  return (
    storedMode(space?.defaultBotComputerMode) ??
    storedMode(space?.organization.defaultBotComputerMode) ??
    resolveDefaultComputerMode()
  );
}

async function computerDefaultMembership(db: MembershipDb, actor: Scope) {
  return db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: {
      organizationId: true,
      role: true,
      member: { select: { role: true } },
      space: { select: { ...defaultsSelect, deletingAt: true } },
    },
  });
}

type Membership = NonNullable<Awaited<ReturnType<typeof computerDefaultMembership>>>;

function canManageDefaults(
  membership: Membership | null,
  scope: ComputerDefaultScope,
): membership is Membership {
  if (!membership || membership.space.deletingAt || membership.member.role === GUEST_ROLE)
    return false;
  return (
    organizationRole(membership.member.role) !== "member" ||
    (scope === "space" && isOwnerRole(membership.role))
  );
}

function view(membership: Membership, scope: ComputerDefaultScope): ComputerDefaultSetting {
  const organizationMode = storedMode(membership.space.organization.defaultBotComputerMode);
  return scope === "organization"
    ? { mode: organizationMode, inheritedMode: resolveDefaultComputerMode() }
    : {
        mode: storedMode(membership.space.defaultBotComputerMode),
        inheritedMode: organizationMode ?? resolveDefaultComputerMode(),
      };
}

export async function readComputerDefault(
  db: PrismaClient,
  actor: Scope,
  scope: ComputerDefaultScope,
) {
  const membership = await computerDefaultMembership(db, actor);
  return canManageDefaults(membership, scope) ? view(membership, scope) : null;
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
          SELECT id FROM space_members
          WHERE "spaceId" = ${actor.spaceId} AND "userId" = ${actor.userId} FOR SHARE
        `;
        const membership = await computerDefaultMembership(tx, actor);
        if (!canManageDefaults(membership, scope)) throw new ComputerDefaultAccessError();
        const setting = view(membership, scope);
        if (mode !== setting.mode) {
          if (scope === "organization") {
            await tx.organization.update({
              where: { id: membership.organizationId },
              data: { defaultBotComputerMode: mode },
            });
          } else {
            await tx.space.update({
              where: { id: actor.spaceId },
              data: { defaultBotComputerMode: mode },
            });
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

export async function isGuestInSpace(db: MembershipDb, actor: Scope): Promise<boolean> {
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
