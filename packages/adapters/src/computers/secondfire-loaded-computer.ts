import type { Prisma } from "@secondfire/db";

/** The fields `loadComputer` selects, named so the web type check can print its result. */
export type LoadedComputer = Pick<
  Prisma.ComputerGetPayload<object>,
  | "id"
  | "homeKey"
  | "providerRef"
  | "kind"
  | "ownConnection"
  | "scope"
  | "state"
  | "spaceId"
  | "userId"
  | "memberBotId"
  | "controlHolder"
  | "controlLeaseId"
  | "controlLeaseExpiresAt"
  | "controlBotId"
  | "runningSince"
  | "awakeUntil"
  | "lastForegroundAt"
  | "homeRevisionAt"
  | "homeBackupPendingAt"
  | "homeSaveLimit"
  | "homeRevision"
  | "homeStorageRevision"
  | "homeDiskId"
  | "restorePending"
  | "updatedAt"
>;
