import type { ArtifactStore } from "@secondfire/adapter-kit";
import { createAdapterContext } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import {
  ATTACHMENT_UPLOAD_CHUNK_EMPTY,
  ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE,
  ATTACHMENT_UPLOAD_OPEN_QUOTA,
  ATTACHMENT_UPLOAD_PART_INVALID,
  ATTACHMENT_UPLOAD_SIZE_MISMATCH,
  AttachmentValidationError,
  deadlineSignal,
} from "@secondfire/core";
import { deriveKey, signedToken } from "@secondfire/core/node/signed-token";
import type { PrismaClient } from "@secondfire/db";
import { advisoryLock, runAsTenant, spaceTakesWork, uploadInflightLock } from "@secondfire/db";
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
    storageKey: `object:${"0".repeat(36)}`,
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
function declaredContentLength(header: string | null): number | null {
  if (header === null) return null;
  const declared = Number(header);
  if (!Number.isInteger(declared) || declared < 0) return Number.NaN;
  return declared;
}

const WRITE_MS = 5 * 60_000;
// The filesystem and object store must have time to finish aborting before expiry.
const WRITE_LEASE_MS = WRITE_MS + 60_000;

class PartRefusal extends Error {
  constructor(readonly status: 409 | 413) {
    super(status === 413 ? ATTACHMENT_UPLOAD_OPEN_QUOTA : ATTACHMENT_UPLOAD_PART_INVALID);
  }
}

class PartReplay extends Error {
  constructor(readonly key: string) {
    super("The part has already been stored.");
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

  let reserved: { id: string; storageKey: string } | undefined;
  let size = 0;
  const bounded = async function* () {
    for await (const chunk of request.body!) {
      size += chunk.byteLength;
      if (size > agreed) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE);
      yield chunk;
    }
    if (!size) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_CHUNK_EMPTY);
    if (size !== agreed) throw new AttachmentValidationError(ATTACHMENT_UPLOAD_SIZE_MISMATCH);
  };
  const cleanupContext = createAdapterContext(
    auth,
    session.botId,
    `artifact-upload-part:${session.uploadId}:${partNumber}`,
  );
  const receipt = (storageKey: string) =>
    c.json(
      {
        partNumber,
        size: agreed,
        receipt: signReceipt({
          uploadId: session.uploadId,
          spaceId: auth.spaceId,
          userId: auth.userId,
          partNumber,
          storageKey,
          size: agreed,
          exp: session.exp,
        }),
      },
      200,
      { "cache-control": "no-store" },
    );

  try {
    await deps.artifacts.putStream(
      {
        name: `upload-part-${session.uploadId}-${partNumber}.bin`,
        mimeType: "application/octet-stream",
        bytes: bounded(),
        beforeWrite: async (storageKey) => {
          reserved = await reservePart(
            deps,
            auth,
            session,
            partNumber,
            agreed,
            maxBytes,
            storageKey,
          );
        },
      },
      { ...cleanupContext, signal: deadlineSignal(WRITE_MS, request.signal) },
    );
    if (!reserved) throw new Error("Artifact storage did not reserve the part");
    const reservation = reserved;
    const committed = await runAsTenant(auth, () =>
      deps.prisma.artifactUploadPart.updateMany({
        where: { ...reservation, writingUntil: { gt: new Date() }, expiresAt: { gt: new Date() } },
        data: { writingUntil: null },
      }),
    );
    if (!committed.count) throw new PartRefusal(409);
    return receipt(reservation.storageKey);
  } catch (error) {
    if (error instanceof PartReplay) return receipt(error.key);
    if (reserved) {
      const row = reserved;
      await bestEffort(
        "remove failed upload part",
        runAsTenant(auth, async () => {
          // A commit with a lost response may have succeeded. Leave that receipt available to retry.
          const current = await deps.prisma.artifactUploadPart.findFirst({
            where: row,
          });
          if (current?.writingUntil === null) return;
          await deps.artifacts.remove(row.storageKey, cleanupContext);
          if (current)
            await deps.prisma.artifactUploadPart.deleteMany({
              where: { ...row, writingUntil: current.writingUntil },
            });
        }),
      );
    }
    if (error instanceof PartRefusal) return c.json({ error: error.message }, error.status);
    if (error instanceof AttachmentValidationError) {
      return c.json(
        { error: error.message },
        error.message === ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE ? 413 : 400,
      );
    }
    throw error;
  }
}

async function reservePart(
  deps: StoreDeps,
  auth: Actor,
  session: SessionPlan,
  partNumber: number,
  agreed: number,
  maxBytes: number,
  storageKey: string,
) {
  return runAsTenant(auth, () =>
    deps.prisma.$transaction(async (tx) => {
      if (!(await spaceTakesWork(tx, auth.spaceId))) throw new PartRefusal(409);
      await advisoryLock(tx, uploadInflightLock(`space:${auth.spaceId}`));
      await advisoryLock(tx, uploadInflightLock(`user:${auth.userId}`));
      const now = new Date();
      if (session.exp <= now.getTime()) throw new PartRefusal(409);
      const existing = await tx.artifactUploadPart.findUnique({
        where: { uploadId_partNumber: { uploadId: session.uploadId, partNumber } },
      });
      if (existing) {
        if (
          existing.userId === auth.userId &&
          existing.spaceId === auth.spaceId &&
          !existing.writingUntil &&
          !existing.storageKey.startsWith("pending:") &&
          existing.expiresAt > now &&
          existing.size === agreed
        )
          throw new PartReplay(existing.storageKey);
        throw new PartRefusal(409);
      }
      const [person] = await tx.$queryRaw<[{ bytes: bigint }]>`
      SELECT public.secondfire_open_upload_bytes() AS bytes`;
      const space = await tx.artifactUploadPart.aggregate({
        where: {
          spaceId: auth.spaceId,
          OR: [{ expiresAt: { gt: now } }, { writingUntil: { gt: now } }],
        },
        _sum: { size: true },
      });
      if (
        person.bytes + BigInt(agreed) > BigInt(maxBytes) ||
        (space._sum.size ?? 0) + agreed > maxBytes
      )
        throw new PartRefusal(413);
      return tx.artifactUploadPart.create({
        data: {
          uploadId: session.uploadId,
          spaceId: auth.spaceId,
          userId: auth.userId,
          partNumber,
          storageKey,
          size: agreed,
          expiresAt: new Date(session.exp),
          writingUntil: new Date(now.getTime() + WRITE_LEASE_MS),
        },
        select: { id: true, storageKey: true },
      });
    }),
  );
}
