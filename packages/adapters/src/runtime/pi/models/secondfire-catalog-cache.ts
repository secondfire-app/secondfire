import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { CatalogPackage } from "./secondfire-catalog-package.js";
import { compareSemver, parseStableSemver } from "./secondfire-npm-verify.js";

const MEBIBYTE = 1024 * 1024;
export const DEFAULT_CATALOG_CACHE_LIMITS = {
  maxPackages: 8,
  maxReads: 32,
  maxTotalBytes: 64 * MEBIBYTE,
  maxFileBytes: 24 * MEBIBYTE,
};
const STALE_TEMPORARY_FILE_MS = 60 * 60_000;
const PACKAGE_FILE = /^pi-ai-(\d+\.\d+\.\d+)\.json$/;
const TEMPORARY_FILE = /^\.pi-ai-[0-9A-Za-z.-]+\.tmp$/;

const storedPackageSchema = z.strictObject({
  format: z.literal(1),
  version: z.string().max(64),
  integrity: z.string().max(200),
  signatures: z.array(z.strictObject({ keyid: z.string(), sig: z.string() })).max(16),
  attestations: z.unknown(),
  tarball: z.base64(),
});

/** Beside the bot homes on the data volume the API and worker share, never inside a home. */
export function defaultCatalogCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.DATA_DIR?.trim() || "./data", "secondfire-model-catalog");
}

interface StoredFile {
  name: string;
  version: string;
  bytes: number;
  /** Changes whenever the file is replaced, so one bad file is read only once. */
  stamp: string;
}

/**
 * Published releases kept on disk exactly as npm served them. Nothing here is trusted: the
 * caller verifies every release again after reading it.
 */
export class CatalogPackageCache {
  /** What this process made of each file, until the file is replaced. */
  private readonly checked = new Map<string, { stamp: string; valid: boolean }>();
  /** Whether the last read stopped at its limit, with files left that may be good. */
  private backlog = false;

  constructor(
    private readonly dir: string,
    private readonly limits = DEFAULT_CATALOG_CACHE_LIMITS,
  ) {}

  /**
   * Hands `accept` the releases added or replaced since the last call, newest first, until enough
   * have proved valid. It throws for a release that is not. Files that fail take no place from
   * the others, and one call reads a bounded number of files; the next one goes on from there.
   */
  async readNew(
    wanted: (version: string) => boolean,
    accept: (release: CatalogPackage) => Promise<unknown>,
    onUnusable: (file: string, error: unknown) => void,
  ): Promise<void> {
    let valid = 0;
    let reads = 0;
    this.backlog = false;
    for (const file of await this.list()) {
      if (valid >= this.limits.maxPackages) return;
      if (!wanted(file.version)) continue;
      let known = this.verdict(file);
      if (known === undefined) {
        if (reads >= this.limits.maxReads) {
          this.backlog = true;
          return;
        }
        reads += 1;
        try {
          await accept(await this.read(file));
          known = true;
        } catch (error) {
          onUnusable(file.name, error);
          known = false;
        }
        this.checked.set(file.name, { stamp: file.stamp, valid: known });
      }
      if (known) valid += 1;
    }
  }

  private verdict(file: StoredFile): boolean | undefined {
    const known = this.checked.get(file.name);
    return known?.stamp === file.stamp ? known.valid : undefined;
  }

  /**
   * Publish a release in one rename, so a reader sees all of it or none, then drop releases that
   * `isRedundant` names, files that failed verification and, past the limits, the oldest ones.
   */
  async save(release: CatalogPackage, isRedundant: (version: string) => boolean): Promise<void> {
    const body = JSON.stringify({
      format: 1,
      version: release.version,
      integrity: release.integrity,
      signatures: release.signatures.map(({ keyid, sig }) => ({ keyid, sig })),
      attestations: release.attestations,
      tarball: release.tarball.toString("base64"),
    });
    if (Buffer.byteLength(body) > this.limits.maxFileBytes)
      throw new Error("Release exceeds the catalog cache file limit");
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const name = `pi-ai-${release.version}.json`;
    const temporary = path.join(this.dir, `.pi-ai-${release.version}-${randomUUID()}.tmp`);
    try {
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(body);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, path.join(this.dir, name));
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    await this.prune(name, isRedundant);
  }

  private async prune(saved: string, isRedundant: (version: string) => boolean): Promise<void> {
    const files = await this.list();
    const written = files.find((file) => file.name === saved);
    if (written) this.checked.set(saved, { stamp: written.stamp, valid: true });
    // Releases this process verified come first, so no other file can push them out.
    const verified = files.filter((file) => this.verdict(file) === true);
    const unread = files.filter((file) => this.verdict(file) === undefined);
    const kept = new Set<StoredFile>();
    let bytes = 0;
    for (const file of [...verified, ...unread]) {
      if (kept.size >= this.limits.maxPackages) break;
      if (bytes + file.bytes > this.limits.maxTotalBytes || isRedundant(file.version)) continue;
      kept.add(file);
      bytes += file.bytes;
    }
    for (const file of files) {
      if (kept.has(file) || (this.backlog && unread.includes(file))) continue;
      await rm(path.join(this.dir, file.name), { force: true });
      this.checked.delete(file.name);
    }
    // A process killed while writing leaves its temporary file behind.
    for (const name of await readdir(this.dir)) {
      if (!TEMPORARY_FILE.test(name)) continue;
      const info = await stat(path.join(this.dir, name)).catch(ignoreMissing);
      if (info && Date.now() - info.mtimeMs > STALE_TEMPORARY_FILE_MS)
        await rm(path.join(this.dir, name), { force: true });
    }
  }

  /** Newest version first. */
  private async list(): Promise<StoredFile[]> {
    const names = (await readdir(this.dir).catch(ignoreMissing)) ?? [];
    const files: StoredFile[] = [];
    for (const name of names) {
      const version = PACKAGE_FILE.exec(name)?.[1];
      if (!version || !parseStableSemver(version)) continue;
      const info = await stat(path.join(this.dir, name)).catch(ignoreMissing);
      if (!info) continue;
      files.push({
        name,
        version,
        bytes: info.size,
        stamp: `${info.ino}:${info.size}:${info.mtimeMs}`,
      });
    }
    return files.sort((a, b) =>
      compareSemver(parseStableSemver(b.version)!, parseStableSemver(a.version)!),
    );
  }

  private async read(file: StoredFile): Promise<CatalogPackage> {
    // No links, and no waiting on a pipe left in place of a file.
    const handle = await open(
      path.join(this.dir, file.name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const { format: _format, ...stored } = storedPackageSchema.parse(
        JSON.parse((await this.readBounded(handle)).toString("utf8")),
      );
      if (stored.version !== file.version) throw new Error("File name does not match its version");
      return { ...stored, tarball: Buffer.from(stored.tarball, "base64") };
    } finally {
      await handle.close();
    }
  }

  private async readBounded(handle: FileHandle): Promise<Buffer> {
    const info = await handle.stat();
    if (info.size > this.limits.maxFileBytes) throw new Error("File exceeds the size limit");
    const buffer = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return buffer.subarray(0, offset);
  }
}

function ignoreMissing(error: unknown): undefined {
  if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
  throw error;
}
