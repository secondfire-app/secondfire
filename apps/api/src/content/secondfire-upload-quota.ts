import { randomUUID } from "node:crypto";
import type { ArtifactStore } from "@secondfire/adapter-kit";
import { createAdapterContext } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import {
  ATTACHMENT_UPLOAD_CHUNK_EMPTY,
  ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE,
  ATTACHMENT_UPLOAD_PART_INVALID,
  ATTACHMENT_UPLOAD_SIZE_MISMATCH,
  ATTACHMENT_UPLOAD_TOO_LARGE,
  AttachmentValidationError,
} from "@secondfire/core";
import { deriveKey, signedToken } from "@secondfire/core/node/signed-token";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem, runAsTenant } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import type { Context } from "hono";

const CLOSE_BODY_LIMIT = 256 * 1024;

type Receipt = {
  uploadId: string;
  spaceId: string;
  userId: string;
  partNumber: number;
  storageKey: string;
  size: number;
  exp: number;
};

const probe = signedToken<Receipt>(
  deriveKey("upload-quota-bound", "upload-quota"),
  { safeParse: (input) => ({ success: true, data: input as Receipt }) },
  () => undefined,
);

function worstReceipt(partNumber: number): string {
  return probe.sign({
    uploadId: "0".repeat(36),
    spaceId: "0".repeat(36),
    userId: "0".repeat(36),
    partNumber,
    storageKey: "0".repeat(36),
    size: 33_554_432,
    exp: 9_999_999_999_999,
  });
}

/** Bytes of a close body whose every receipt is as long as the longest id we issue. */
export function closeBodyBytes(partCount: number): number {
  const receipt = worstReceipt(partCount);
  const parts = Array.from({ length: partCount }, () => ({ partNumber: partCount, receipt }));
  return Buffer.byteLength(JSON.stringify({ parts }));
}

function largestPartCount(limit: number): number {
  let low = 1;
  let high = 1000;
  let best = 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (closeBodyBytes(mid) <= limit) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/** Largest part count whose worst-case close body fits in the JSON limit. */
export const MAX_CHUNKED_PARTS = largestPartCount(CLOSE_BODY_LIMIT);

export function agreedPartSize(
  session: { size: number; chunkSize: number; partCount: number },
  partNumber: number,
): number {
  if (partNumber < session.partCount) return session.chunkSize;
  return session.size - session.chunkSize * (session.partCount - 1);
}

/** A missing length is unknown. Zero is a declared empty body. */
export function declaredContentLength(header: string | null): number | null {
  if (header === null) return null;
  const declared = Number(header);
  if (!Number.isInteger(declared) || declared < 0) return Number.NaN;
  return declared;
}

export type LiveUploadPart = {
  uploadId: string;
  partNumber: number;
  userId: string;
  spaceId: string;
  size: number;
  expiresAt: Date;
};

export function inflightBytes(
  parts: LiveUploadPart[],
  scope: { userId: string } | { spaceId: string },
  now: Date,
  except?: { uploadId: string; partNumber: number },
): number {
  return parts.reduce((sum, part) => {
    if (part.expiresAt <= now) return sum;
    if ("userId" in scope && part.userId !== scope.userId) return sum;
    if ("spaceId" in scope && part.spaceId !== scope.spaceId) return sum;
    if (except && part.uploadId === except.uploadId && part.partNumber === except.partNumber) {
      return sum;
    }
    return sum + part.size;
  }, 0);
}

export function partFitsCap(
  userBytes: number,
  spaceBytes: number,
  agreed: number,
  cap: number,
): boolean {
  return userBytes + agreed <= cap && spaceBytes + agreed <= cap;
}

/** Real blob ids. A reservation key has no file, so expiry must not try to remove one. */
export function uploadPartCleanupKeys(part: {
  storageKey: string;
  replacedStorageKey?: string | null;
}): string[] {
  const keys: string[] = [];
  if (!part.storageKey.startsWith("pending:")) keys.push(part.storageKey);
  if (part.replacedStorageKey && !part.replacedStorageKey.startsWith("pending:")) {
    keys.push(part.replacedStorageKey);
  }
  return keys;
}

const tails = new Map<string, Promise<void>>();

function hold(key: string): Promise<() => void> {
  const previous = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  tails.set(key, tail);
  return previous.then(() => () => {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  });
}

export async function withUploadLocks<T>(keys: string[], task: () => Promise<T>): Promise<T> {
  const releases: Array<() => void> = [];
  try {
    for (const key of [...new Set(keys)].sort()) releases.push(await hold(key));
    return await task();
  } finally {
    for (const release of releases.reverse()) release();
  }
}

type SessionPlan = {
  uploadId: string;
  size: number;
  chunkSize: number;
  partCount: number;
  exp: number;
  botId: string;
};

type StoreDeps = {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
};

/**
 * Saves one agreed part. The byte cap is reserved before the file is written, and two sends of
 * the same part cannot each leave a file behind.
 */
export async function storeAgreedUploadPart(
  c: Context,
  deps: StoreDeps,
  auth: Actor,
  session: SessionPlan,
  partNumber: number,
  request: Request,
  maxBytes: number,
  signReceipt: (value: Receipt) => string,
): Promise<Response> {
  const agreed = agreedPartSize(session, partNumber);
  const declared = declaredContentLength(request.headers.get("content-length"));
  if (declared === null || declared !== agreed) {
    if (declared !== null) {
      const tooBig = declared > agreed;
      return c.json(
        {
          error: tooBig ? ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE : ATTACHMENT_UPLOAD_SIZE_MISMATCH,
        },
        tooBig ? 413 : 400,
      );
    }
  }
  if (!request.body) return c.json({ error: ATTACHMENT_UPLOAD_PART_INVALID }, 400);

  const locks = [`upload-user:${auth.userId}`, `upload-space:${auth.spaceId}`];
  return withUploadLocks(locks, async () => {
    const reserved = await reservePart(deps, auth, session, partNumber, agreed, maxBytes);
    if (reserved === "over-cap") return c.json({ error: ATTACHMENT_UPLOAD_TOO_LARGE }, 413);

    let size = 0;
    const bounded = async function* () {
      for await (const chunk of request.body!) {
        size += chunk.byteLength;
        if (size > agreed) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE);
        yield chunk;
      }
      if (size === 0) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_CHUNK_EMPTY);
      if (size !== agreed) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_SIZE_MISMATCH);
    };
    const cleanupContext = createAdapterContext(
      auth,
      session.botId,
      `artifact-upload-part:${session.uploadId}:${partNumber}`,
    );
    let storedId: string | null = null;
    try {
      const stored = await deps.artifacts.putStream(
        {
          name: `upload-part-${session.uploadId}-${partNumber}.bin`,
          mimeType: "application/octet-stream",
          bytes: bounded(),
        },
        { ...cleanupContext, signal: request.signal },
      );
      storedId = stored.id;
      await runAsTenant(auth, () =>
        deps.prisma.artifactUploadPart.update({
          where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
          data: { storageKey: stored.id, size: agreed },
        }),
      );
    } catch (error) {
      if (storedId) {
        await bestEffort(
          "remove untracked upload part",
          deps.artifacts.remove(storedId, cleanupContext),
        );
      }
      await restorePart(deps, auth, session, partNumber, reserved);
      if (error instanceof AttachmentValidationError) {
        const tooBig = error.message === ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE;
        return c.json({ error: error.message }, tooBig ? 413 : 400);
      }
      throw error;
    }

    if (reserved.previousKey && reserved.previousKey !== storedId) {
      await bestEffort(
        "remove superseded upload part",
        deps.artifacts.remove(reserved.previousKey, cleanupContext),
      );
      await bestEffort(
        "clear superseded upload pointer",
        runAsTenant(auth, () =>
          deps.prisma.artifactUploadPart.update({
            where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
            data: { replacedStorageKey: null },
          }),
        ),
      );
    }

    const receipt = signReceipt({
      uploadId: session.uploadId,
      spaceId: auth.spaceId,
      userId: auth.userId,
      partNumber,
      storageKey: storedId,
      size: agreed,
      exp: session.exp,
    });
    return c.json({ partNumber, size: agreed, receipt }, 200, { "cache-control": "no-store" });
  });
}

type Reservation = {
  previousKey: string | null;
  previousSize: number | null;
};

async function reservePart(
  deps: StoreDeps,
  auth: Actor,
  session: SessionPlan,
  partNumber: number,
  agreed: number,
  maxBytes: number,
): Promise<Reservation | "over-cap"> {
  return runAsTenant(auth, () =>
    deps.prisma.$transaction(async (tx) => {
      const lockKeys = [`upload-user:${auth.userId}`, `upload-space:${auth.spaceId}`].sort();
      for (const lockKey of lockKeys) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      }
      const now = new Date();
      const live = await tx.artifactUploadPart.findMany({
        where: {
          OR: [{ userId: auth.userId }, { spaceId: auth.spaceId }],
          expiresAt: { gt: now },
        },
        select: {
          uploadId: true,
          partNumber: true,
          userId: true,
          spaceId: true,
          size: true,
          expiresAt: true,
        },
      });
      const except = { uploadId: session.uploadId, partNumber };
      const userBytes = inflightBytes(live, { userId: auth.userId }, now, except);
      const spaceBytes = inflightBytes(live, { spaceId: auth.spaceId }, now, except);
      if (!partFitsCap(userBytes, spaceBytes, agreed, maxBytes)) return "over-cap";

      const existing = await tx.artifactUploadPart.findUnique({
        where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
      });
      if (existing && (existing.spaceId !== auth.spaceId || existing.userId !== auth.userId)) {
        throw new AttachmentValidationError(ATTACHMENT_UPLOAD_PART_INVALID);
      }
      const previousKey =
        existing && !existing.storageKey.startsWith("pending:")
          ? existing.storageKey
          : (existing?.replacedStorageKey ?? null);
      await tx.artifactUploadPart.upsert({
        where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
        create: {
          uploadId: session.uploadId,
          spaceId: auth.spaceId,
          userId: auth.userId,
          partNumber,
          storageKey: `pending:${randomUUID()}`,
          replacedStorageKey: previousKey,
          size: agreed,
          expiresAt: new Date(session.exp),
        },
        update: {
          storageKey: `pending:${randomUUID()}`,
          replacedStorageKey: previousKey,
          size: agreed,
          expiresAt: new Date(session.exp),
        },
      });
      return { previousKey, previousSize: existing?.size ?? null };
    }),
  );
}

async function restorePart(
  deps: StoreDeps,
  auth: Actor,
  session: SessionPlan,
  partNumber: number,
  reserved: Reservation,
): Promise<void> {
  await bestEffort(
    "restore upload part reservation",
    runAsTenant(auth, async () => {
      if (!reserved.previousKey) {
        await deps.prisma.artifactUploadPart.deleteMany({
          where: { uploadId: session.uploadId, partNumber },
        });
        return;
      }
      await deps.prisma.artifactUploadPart.update({
        where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
        data: {
          storageKey: reserved.previousKey,
          replacedStorageKey: null,
          size: reserved.previousSize ?? agreedPartSize(session, partNumber),
        },
      });
    }),
  );
}

/** Deletes a replaced blob even when the part itself has not expired. */
export async function clearReplacedUploadPointers(
  deps: StoreDeps,
  signal?: AbortSignal,
): Promise<void> {
  const carrying = await runAsSystem("list replaced artifact upload parts", () =>
    deps.prisma.artifactUploadPart.findMany({
      where: { replacedStorageKey: { not: null } },
      select: { id: true, spaceId: true, userId: true, replacedStorageKey: true },
      take: 200,
    }),
  );
  for (const part of carrying) {
    if (signal?.aborted || !part.replacedStorageKey) continue;
    if (part.replacedStorageKey.startsWith("pending:")) {
      await runAsSystem("clear replaced artifact upload pointer", () =>
        deps.prisma.artifactUploadPart.update({
          where: { id: part.id },
          data: { replacedStorageKey: null },
        }),
      );
      continue;
    }
    const context = createAdapterContext(
      { spaceId: part.spaceId, userId: part.userId },
      "artifact-upload-sweep",
      `artifact-upload-replaced:${part.id}`,
    );
    try {
      await deps.artifacts.remove(part.replacedStorageKey, context);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") continue;
    }
    await runAsSystem("clear replaced artifact upload pointer", () =>
      deps.prisma.artifactUploadPart.update({
        where: { id: part.id },
        data: { replacedStorageKey: null },
      }),
    );
  }
}
