import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  opendir,
  realpath,
  rename,
  rmdir,
  unlink,
} from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { ORPCError } from "@orpc/server";
import type { MemorySheetDocument } from "@rakazo/contracts";
import { MEMORY_SHEET_MAX_BYTES, MEMORY_SHEET_MAX_COUNT } from "@rakazo/contracts";
import { parseMemorySheet, resolveMemoryReferences, validMemoryPath } from "@rakazo/core";

function badPath(): never {
  throw new ORPCError("BAD_REQUEST", { message: "Percorso del foglio non valido." });
}
function conflict(): never {
  throw new ORPCError("CONFLICT", {
    message: "Il foglio è cambiato. Conserva le tue modifiche e riapri il foglio prima di salvare.",
  });
}
function tooLarge(): never {
  throw new ORPCError("PAYLOAD_TOO_LARGE", {
    message: "La memoria supera il limite di 2.000 fogli o di 256 KB per foglio.",
  });
}
function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}
function digest(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

/** No database or agent tools. Every caller must first pass the human-session route guard. */
export class MemoryFiles {
  constructor(private readonly directory: string) {}

  private async root() {
    const root = resolve(this.directory);
    try {
      const stat = await lstat(root);
      if (!stat.isDirectory())
        throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
      if (stat.isSymbolicLink()) badPath();
      return await realpath(root);
    } catch (error) {
      if (isMissing(error) || (error as NodeJS.ErrnoException).code === "ENOTDIR")
        throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
      throw error;
    }
  }

  /** Reject all symlinks, including internal ones: traversal never follows an alias. */
  private async location(path: string, created?: string[]) {
    if (!validMemoryPath(path)) badPath();
    const root = await this.root();
    let current = root;
    const parts = path.split("/");
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      const leaf = index === parts.length - 1;
      let stat: Awaited<ReturnType<typeof lstat>>;
      try {
        stat = await lstat(current);
      } catch (error) {
        if (!isMissing(error)) throw error;
        if (leaf || !created) return { root, target: join(root, path) };
        try {
          await mkdir(current);
          created.push(current);
        } catch (createError) {
          if ((createError as NodeJS.ErrnoException).code !== "EEXIST") throw createError;
        }
        stat = await lstat(current);
      }
      if (stat.isSymbolicLink() || (leaf ? !stat.isFile() : !stat.isDirectory())) badPath();
      const canonical = await realpath(current);
      const inside = relative(root, canonical);
      if (inside.startsWith("..") || resolve(root, inside) !== canonical) badPath();
    }
    return { root, target: current };
  }

  async read(path: string, knownPaths?: ReadonlySet<string>): Promise<MemorySheetDocument> {
    try {
      const { target } = await this.location(path);
      const handle = await open(
        target,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const before = await handle.stat({ bigint: true });
        if (!before.isFile()) badPath();
        if (before.size > BigInt(MEMORY_SHEET_MAX_BYTES)) tooLarge();
        const buffer = Buffer.alloc(MEMORY_SHEET_MAX_BYTES + 1);
        let length = 0;
        while (length < buffer.length) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
          if (!bytesRead) break;
          length += bytesRead;
        }
        if (length > MEMORY_SHEET_MAX_BYTES) tooLarge();
        const after = await handle.stat({ bigint: true });
        if (
          before.mtimeNs !== after.mtimeNs ||
          before.ctimeNs !== after.ctimeNs ||
          before.size !== after.size
        )
          conflict();
        // Re-check ancestors before returning bytes: a folder replaced during the read is refused.
        if ((await this.location(path)).target !== target) badPath();
        const content = buffer.subarray(0, length).toString("utf8");
        const revision = digest(
          `${after.ino}:${after.mtimeNs}:${after.ctimeNs}:${digest(buffer.subarray(0, length))}`,
        );
        const { references, ...parsed } = parseMemorySheet(path, content);
        const existing =
          knownPaths ?? (references.length ? new Set(await this.paths()) : new Set<string>());
        return {
          ...parsed,
          agentName: parsed.folder.charAt(0).toUpperCase() + parsed.folder.slice(1),
          // Markdown and wiki links share one reader; a missing sheet stays out of the map.
          links: resolveMemoryReferences(path, references, existing).links,
          content,
          revision,
          updatedAt: new Date(Number(after.mtimeMs)).toISOString(),
          color: "#8A8A8A",
        };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (isMissing(error)) throw new ORPCError("NOT_FOUND", { message: "Foglio non trovato." });
      throw error;
    }
  }

  private async paths() {
    const root = await this.root();
    const paths: string[] = [];
    let directories = 0;
    const walk = async (folder: string, depth: number) => {
      if (depth >= 8) return;
      if (++directories > MEMORY_SHEET_MAX_COUNT) tooLarge();
      const absolute = join(root, folder);
      if ((await lstat(absolute)).isSymbolicLink()) badPath();
      const entries = await opendir(absolute);
      for await (const entry of entries) {
        if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await walk(path, depth + 1);
        else if (entry.isFile() && entry.name.endsWith(".md")) {
          paths.push(path);
          if (paths.length > MEMORY_SHEET_MAX_COUNT) tooLarge();
        }
      }
    };
    await walk("", 0);
    return paths.sort();
  }

  /** Every sheet with its text, read one at a time like the list; unreadable sheets are left out. */
  async documents() {
    const paths = await this.paths();
    const existing = new Set(paths);
    const documents: MemorySheetDocument[] = [];
    for (const path of paths) {
      try {
        documents.push(await this.read(path, existing));
      } catch (error) {
        if (
          error instanceof ORPCError &&
          ["NOT_FOUND", "BAD_REQUEST", "PAYLOAD_TOO_LARGE", "CONFLICT"].includes(error.code)
        )
          continue;
        throw error;
      }
    }
    return documents;
  }

  async list(query = "") {
    const paths = await this.paths();
    const existing = new Set(paths);
    const sheets = [];
    let skipped = 0;
    const needle = query.trim().toLowerCase();
    // Sequential bounded reads avoid retaining 2,000 full document buffers at once.
    for (const path of paths) {
      let document: MemorySheetDocument | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          document = await this.read(path, existing);
          break;
        } catch (error) {
          if (error instanceof ORPCError) {
            if (error.code === "NOT_FOUND") break;
            if (!["BAD_REQUEST", "PAYLOAD_TOO_LARGE", "CONFLICT"].includes(error.code)) throw error;
            if (error.code === "CONFLICT" && attempt === 0) continue;
          } else if (
            !["EACCES", "EPERM", "EISDIR"].includes((error as NodeJS.ErrnoException)?.code ?? "")
          )
            throw error;
          skipped++;
          break;
        }
      }
      if (!document) continue;
      const { content, body: _body, ...sheet } = document;
      if (
        needle &&
        !`${sheet.title}\n${sheet.description}\n${content}`.toLowerCase().includes(needle)
      )
        continue;
      sheets.push(sheet);
    }
    return { sheets, skipped };
  }

  /** The lock also serializes separate API processes; old empty locks are abandoned. */
  private async acquire(root: string, path: string) {
    const lock = join(root, `.koala-memory-${digest(path)}.lock`);
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const busy = () =>
        new ORPCError("MEMORY_BUSY", {
          status: 423,
          message: "Qualcun altro sta salvando questo foglio. Riprova.",
        });
      try {
        const observed = await lstat(lock);
        if (Date.now() - observed.mtimeMs <= 60_000) throw busy();
        const stale = `${lock}.stale-${randomUUID()}`;
        await rename(lock, stale);
        try {
          if ((await lstat(stale)).ino !== observed.ino) throw busy();
        } finally {
          await rmdir(stale);
        }
      } catch (staleError) {
        if (!isMissing(staleError)) throw staleError;
      }
      try {
        await mkdir(lock, { mode: 0o700 });
      } catch (retryError) {
        if ((retryError as NodeJS.ErrnoException).code === "EEXIST") throw busy();
        throw retryError;
      }
    }
    return lock;
  }

  /**
   * Koala fork, memoria pulita: deletes one sheet, only at the revision the caller read. The
   * keeper uses it for an identical copy, after saving its text so a person can bring it back.
   */
  async remove(input: { path: string; expectedRevision: string }) {
    const { root, target } = await this.location(input.path);
    const lock = await this.acquire(root, input.path);
    try {
      if ((await this.read(input.path)).revision !== input.expectedRevision) conflict();
      if ((await this.location(input.path)).target !== target) badPath();
      await unlink(target);
    } finally {
      await rmdir(lock).catch((error) => {
        if (!isMissing(error)) throw error;
      });
    }
  }

  async write(input: { path: string; content: string; expectedRevision: string | null }) {
    if (!validMemoryPath(input.path)) badPath();
    if (Buffer.byteLength(input.content, "utf8") > MEMORY_SHEET_MAX_BYTES) tooLarge();
    const { root, target } = await this.location(input.path);
    const lock = await this.acquire(root, input.path);
    const created: string[] = [];
    let published = false;
    const temporary = join(dirname(target), `.koala-memory-${randomUUID()}.tmp`);
    try {
      const checkRevision = async () => {
        let current: MemorySheetDocument | null = null;
        try {
          current = await this.read(input.path);
        } catch (error) {
          if (!(error instanceof ORPCError && error.code === "NOT_FOUND")) throw error;
        }
        if ((current?.revision ?? null) !== input.expectedRevision) conflict();
      };
      await checkRevision();
      if (input.expectedRevision === null && (await this.paths()).length >= MEMORY_SHEET_MAX_COUNT)
        tooLarge();
      // Validate revision and collection limits before creating any parent folders.
      await this.location(input.path, created);
      const mode = input.expectedRevision === null ? null : (await lstat(target)).mode & 0o7777;
      const parent = await lstat(dirname(target));
      const handle = await open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o666,
      );
      try {
        await handle.writeFile(input.content, "utf8");
        if (mode !== null) await handle.chmod(mode);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await checkRevision();
      const final = await this.location(input.path);
      const currentParent = await lstat(dirname(final.target));
      if (
        final.target !== target ||
        parent.ino !== currentParent.ino ||
        parent.dev !== currentParent.dev
      )
        badPath();
      if (input.expectedRevision === null) {
        // Atomic no-clobber publication: an external creator must never lose its file.
        try {
          await link(temporary, target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST") conflict();
          throw error;
        }
        await unlink(temporary);
      } else await rename(temporary, target);
      published = true;
      return await this.read(input.path);
    } finally {
      try {
        try {
          await unlink(temporary).catch((error) => {
            if (!isMissing(error)) throw error;
          });
        } finally {
          if (!published)
            for (const directory of created.reverse()) {
              await rmdir(directory).catch((error) => {
                if (!isMissing(error) && (error as NodeJS.ErrnoException).code !== "ENOTEMPTY")
                  throw error;
              });
            }
        }
      } finally {
        await rmdir(lock).catch((error) => {
          if (!isMissing(error)) throw error;
        });
      }
    }
  }
}
