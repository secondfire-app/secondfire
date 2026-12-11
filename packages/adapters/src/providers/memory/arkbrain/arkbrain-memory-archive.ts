import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import type { AdapterContext } from "@rakazo/adapter-kit";
import type { MemoryDependencies } from "./organization-memory.js";
import { loadMemoryCredential, saveMemoryCredential } from "./organization-memory.js";

export type MemoryArchiveRecord = {
  id: string;
  sha256: string;
  secret_id: string;
  created_at: string;
};

export class MemoryArchiveError extends Error {
  constructor() {
    super("The encrypted memory archive could not be written or verified");
  }
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const additionalData = (organizationId: string, id: string) =>
  Buffer.from(`koala-memory-archive:${organizationId}:${id}`);

/** AES-256-GCM: the 12-byte nonce, then the 16-byte tag, then the ciphertext. */
export function sealArchive(key: Buffer, organizationId: string, id: string, plaintext: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(additionalData(organizationId, id));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function openArchive(key: Buffer, organizationId: string, id: string, sealed: Buffer) {
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
  decipher.setAAD(additionalData(organizationId, id));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

/** Reads an archive back and checks its stored SHA-256 before decrypting it. */
export async function readMemoryArchive(
  { prisma, secrets }: MemoryDependencies,
  organizationId: string,
  id: string,
  signal?: AbortSignal,
) {
  const [row] = await prisma.$queryRaw<{ secret_id: string; sha256: string; ciphertext: Buffer }[]>`
    SELECT secret_id, sha256, ciphertext FROM koala_organization_memory_archives
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}
  `;
  if (!row || sha256(row.ciphertext) !== row.sha256) throw new MemoryArchiveError();
  const key = Buffer.from(
    await loadMemoryCredential(prisma, secrets, organizationId, row.secret_id, signal),
    "base64",
  );
  try {
    return openArchive(key, organizationId, id, Buffer.from(row.ciphertext));
  } catch {
    throw new MemoryArchiveError();
  }
}

/**
 * Stores an encrypted archive and verifies it by reading it back. Any failure is a
 * `MemoryArchiveError`, so the caller stops before it removes anything.
 */
export async function writeMemoryArchive(
  deps: MemoryDependencies,
  organizationId: string,
  kind: "migration" | "return",
  content: unknown,
  context: AdapterContext,
): Promise<MemoryArchiveRecord> {
  try {
    const id = randomUUID();
    const plaintext = Buffer.from(JSON.stringify(content));
    const key = randomBytes(32);
    const sealed = sealArchive(key, organizationId, id, plaintext);
    const digest = sha256(sealed);
    const record = await deps.prisma.$transaction(async (tx) => {
      const secretId = await saveMemoryCredential(
        tx,
        deps.secrets,
        organizationId,
        key.toString("base64"),
        context,
      );
      const [row] = await tx.$queryRaw<{ created_at: Date }[]>`
        INSERT INTO koala_organization_memory_archives (id, organization_id, kind, secret_id, sha256, ciphertext)
        VALUES (${id}::uuid, ${organizationId}, ${kind}, ${secretId}, ${digest}, ${sealed})
        RETURNING created_at
      `;
      if (!row) throw new MemoryArchiveError();
      return { id, sha256: digest, secret_id: secretId, created_at: row.created_at.toISOString() };
    });
    const verified = await readMemoryArchive(deps, organizationId, id, context.signal);
    if (sha256(verified) !== sha256(plaintext)) throw new MemoryArchiveError();
    return record;
  } catch {
    throw new MemoryArchiveError();
  }
}
