import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";

export interface TarExtractLimits {
  maxCompressedBytes: number;
  maxDecompressedBytes: number;
  maxEntries: number;
  maxFileBytes: number;
}

export const DEFAULT_TAR_EXTRACT_LIMITS: TarExtractLimits = {
  maxCompressedBytes: 16 * 1024 * 1024,
  maxDecompressedBytes: 64 * 1024 * 1024,
  maxEntries: 2_000,
  maxFileBytes: 2 * 1024 * 1024,
};

const BLOCK_SIZE = 512;
const MAX_LONG_NAME_BYTES = 4_096;
const MAX_PAX_HEADER_BYTES = 64 * 1024;
const ALLOWED_PAX_KEYS = new Set([
  "path",
  "size",
  "mtime",
  "atime",
  "ctime",
  "uid",
  "gid",
  "uname",
  "gname",
]);
const ALLOWED_GLOBAL_PAX_KEYS = new Set([
  "mtime",
  "atime",
  "ctime",
  "uid",
  "gid",
  "uname",
  "gname",
]);

function isAllowedPaxKey(key: string, allowed: ReadonlySet<string>): boolean {
  return allowed.has(key) || key.startsWith("LIBARCHIVE.") || key.startsWith("SCHILY.");
}

/**
 * Decompress a `.tgz` archive in memory and extract only the requested regular files.
 * Never writes to disk and rejects symlinks, hardlinks, special files, traversal or
 * anomalous paths, duplicate paths, malformed headers, and size/entry overflows.
 */
export async function extractTarGzFiles(
  compressed: Uint8Array,
  expectedPaths: readonly string[],
  overrides: Partial<TarExtractLimits> = {},
): Promise<Map<string, Buffer>> {
  const limits: TarExtractLimits = { ...DEFAULT_TAR_EXTRACT_LIMITS, ...overrides };
  if (compressed.byteLength === 0) {
    throw new Error("Archive is empty");
  }
  if (compressed.byteLength > limits.maxCompressedBytes) {
    throw new Error("Archive exceeds compressed byte limit");
  }
  if (compressed.byteLength < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
    throw new Error("Archive is not a valid gzip stream");
  }
  const tarBytes = await gunzipBounded(compressed, limits.maxDecompressedBytes);
  return parseTarFiles(tarBytes, expectedPaths, limits);
}

async function gunzipBounded(compressed: Uint8Array, maxBytes: number): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const gunzip = createGunzip({ maxOutputLength: maxBytes });
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      reject(error);
    };
    gunzip.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        fail(new Error("Archive exceeds decompressed byte limit"));
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on("error", (error: Error) => {
      if (error.message.toLowerCase().includes("maxoutputlength")) {
        fail(new Error("Archive exceeds decompressed byte limit"));
        return;
      }
      fail(new Error(`Archive decompression failed: ${error.message}`));
    });
    gunzip.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });
    const source = Readable.from([compressed]);
    source.on("error", (error: Error) => fail(error));
    source.pipe(gunzip);
  });
}

function parseTarFiles(
  tar: Buffer,
  expectedPaths: readonly string[],
  limits: TarExtractLimits,
): Map<string, Buffer> {
  if (tar.byteLength < BLOCK_SIZE || tar.byteLength % BLOCK_SIZE !== 0) {
    throw new Error("Archive has invalid tar block alignment");
  }
  const expected = new Set(expectedPaths);
  const extracted = new Map<string, Buffer>();
  const seenPaths = new Set<string>();
  let offset = 0;
  let entries = 0;
  let pendingPax: { path?: string; size?: number } | undefined;
  let pendingLongName: string | undefined;

  while (offset + BLOCK_SIZE <= tar.byteLength) {
    const header = tar.subarray(offset, offset + BLOCK_SIZE);
    if (isAllZero(header)) {
      if (pendingPax || pendingLongName) {
        throw new Error("Archive ended with a dangling extended header");
      }
      offset += BLOCK_SIZE;
      while (offset + BLOCK_SIZE <= tar.byteLength) {
        if (!isAllZero(tar.subarray(offset, offset + BLOCK_SIZE))) {
          throw new Error("Archive contains non-zero data after end-of-archive marker");
        }
        offset += BLOCK_SIZE;
      }
      break;
    }

    entries += 1;
    if (entries > limits.maxEntries) {
      throw new Error("Archive exceeds entry count limit");
    }

    verifyHeaderChecksum(header);
    const typeflag = String.fromCharCode(header[156]!);
    const headerSize = parseTarSize(header.subarray(124, 136));
    const dataStart = offset + BLOCK_SIZE;

    if (typeflag === "x" || typeflag === "g") {
      if (typeflag === "x" && (pendingPax || pendingLongName)) {
        throw new Error("Archive contains nested PAX headers");
      }
      if (headerSize > MAX_PAX_HEADER_BYTES) {
        throw new Error("Archive PAX header exceeds size limit");
      }
      const dataEnd = dataStart + headerSize;
      const nextOffset = advanceTarOffset(dataStart, headerSize, tar.byteLength);
      const parsed = parsePaxHeader(
        tar.subarray(dataStart, dataEnd),
        typeflag === "g" ? ALLOWED_GLOBAL_PAX_KEYS : ALLOWED_PAX_KEYS,
      );
      if (typeflag === "x") pendingPax = parsed;
      offset = nextOffset;
      continue;
    }

    if (typeflag === "L") {
      if (pendingLongName) {
        throw new Error("Archive contains duplicate GNU long name headers");
      }
      if (headerSize === 0 || headerSize > MAX_LONG_NAME_BYTES) {
        throw new Error("Archive GNU long name exceeds size limit");
      }
      const dataEnd = dataStart + headerSize;
      const nextOffset = advanceTarOffset(dataStart, headerSize, tar.byteLength);
      pendingLongName = readNullTerminatedUtf8(tar.subarray(dataStart, dataEnd));
      offset = nextOffset;
      continue;
    }

    if (typeflag !== "0" && typeflag !== "\0" && typeflag !== "5") {
      throw new Error(`Archive contains disallowed entry type "${typeflag}"`);
    }

    const size = pendingPax?.size ?? headerSize;
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error("Archive entry has invalid size");
    }
    const rawPath = pendingPax?.path ?? pendingLongName ?? readHeaderPath(header);
    pendingPax = undefined;
    pendingLongName = undefined;

    const isDirectory = typeflag === "5";
    if (isDirectory && size !== 0) {
      throw new Error("Archive directory entry must have zero size");
    }
    const normalizedPath = normalizeTarPath(rawPath, isDirectory);
    if (seenPaths.has(normalizedPath)) {
      throw new Error(`Archive contains duplicate path "${normalizedPath}"`);
    }
    seenPaths.add(normalizedPath);

    const dataEnd = dataStart + size;
    const nextOffset = advanceTarOffset(dataStart, size, tar.byteLength);

    if (expected.has(normalizedPath)) {
      if (isDirectory) {
        throw new Error(`Expected regular file "${normalizedPath}", found directory`);
      }
      if (size > limits.maxFileBytes) {
        throw new Error(`Archive file "${normalizedPath}" exceeds byte limit`);
      }
      extracted.set(normalizedPath, Buffer.from(tar.subarray(dataStart, dataEnd)));
    }
    offset = nextOffset;
  }

  if (pendingPax || pendingLongName) {
    throw new Error("Archive ended with a dangling extended header");
  }
  for (const path of expectedPaths) {
    if (!extracted.has(path)) {
      throw new Error(`Archive is missing expected file "${path}"`);
    }
  }
  return extracted;
}

function advanceTarOffset(dataStart: number, size: number, totalLength: number): number {
  const padded = Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
  const next = dataStart + padded;
  if (next > totalLength || dataStart + size > totalLength) {
    throw new Error("Archive is truncated");
  }
  return next;
}

function isAllZero(block: Uint8Array): boolean {
  for (let i = 0; i < block.length; i += 1) {
    if (block[i] !== 0) return false;
  }
  return true;
}

function verifyHeaderChecksum(header: Uint8Array): void {
  const rawField = readNullTerminatedAscii(header.subarray(148, 156)).trim();
  if (!/^[0-7]+$/.test(rawField)) {
    throw new Error("Archive header has invalid checksum field");
  }
  const expected = Number.parseInt(rawField, 8);
  let unsignedSum = 0;
  for (let i = 0; i < BLOCK_SIZE; i += 1) {
    unsignedSum += i >= 148 && i < 156 ? 0x20 : header[i]!;
  }
  if (unsignedSum !== expected) {
    throw new Error("Archive header checksum mismatch");
  }
}

function parseTarSize(field: Uint8Array): number {
  if ((field[0]! & 0x80) !== 0) {
    if ((field[0]! & 0x40) !== 0) {
      throw new Error("Archive entry has negative base-256 size");
    }
    let value = 0n;
    for (let i = 1; i < field.length; i += 1) {
      value = (value << 8n) | BigInt(field[i]!);
    }
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("Archive entry size exceeds safe integer range");
    }
    return Number(value);
  }
  const raw = readNullTerminatedAscii(field).trim();
  if (raw === "") return 0;
  if (!/^[0-7]+$/.test(raw)) {
    throw new Error("Archive entry has invalid octal size");
  }
  const parsed = Number.parseInt(raw, 8);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error("Archive entry has invalid size");
  }
  return parsed;
}

function readHeaderPath(header: Uint8Array): string {
  const name = readNullTerminatedUtf8(header.subarray(0, 100));
  const prefix = readNullTerminatedUtf8(header.subarray(345, 500));
  return prefix ? `${prefix}/${name}` : name;
}

function readNullTerminatedAscii(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const slice = end === -1 ? bytes : bytes.subarray(0, end);
  return Buffer.from(slice).toString("ascii");
}

function readNullTerminatedUtf8(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const slice = end === -1 ? bytes : bytes.subarray(0, end);
  return Buffer.from(slice).toString("utf8");
}

function parsePaxHeader(
  bytes: Uint8Array,
  allowedKeys: ReadonlySet<string>,
): { path?: string; size?: number } {
  const result: { path?: string; size?: number } = {};
  let offset = 0;
  while (offset < bytes.byteLength) {
    const space = bytes.indexOf(0x20, offset);
    if (space === -1 || space === offset) {
      throw new Error("Malformed PAX record length");
    }
    const lenStr = Buffer.from(bytes.subarray(offset, space)).toString("ascii");
    if (!/^[1-9]\d*$/.test(lenStr)) {
      throw new Error("Invalid PAX record length");
    }
    const recordLength = Number.parseInt(lenStr, 10);
    if (!Number.isSafeInteger(recordLength) || offset + recordLength > bytes.byteLength) {
      throw new Error("Truncated PAX record");
    }
    if (bytes[offset + recordLength - 1] !== 0x0a) {
      throw new Error("PAX record missing newline terminator");
    }
    const body = Buffer.from(bytes.subarray(space + 1, offset + recordLength - 1)).toString("utf8");
    const eq = body.indexOf("=");
    if (eq <= 0) {
      throw new Error("Malformed PAX key/value entry");
    }
    const key = body.slice(0, eq);
    const value = body.slice(eq + 1);
    if (!isAllowedPaxKey(key, allowedKeys)) {
      throw new Error(`Disallowed PAX header key "${key}"`);
    }
    if (key === "path") {
      result.path = value;
    } else if (key === "size") {
      if (!/^(0|[1-9]\d*)$/.test(value)) {
        throw new Error("Invalid PAX size value");
      }
      const parsed = Number.parseInt(value, 10);
      if (!Number.isSafeInteger(parsed)) {
        throw new Error("PAX size exceeds safe integer range");
      }
      result.size = parsed;
    }
    offset += recordLength;
  }
  return result;
}

function normalizeTarPath(raw: string, isDirectory: boolean): string {
  if (!raw || raw.length > 512) {
    throw new Error("Archive entry has empty or oversized path");
  }
  // Reject control characters, NUL bytes, backslashes, and Windows drive prefixes.
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || raw[i] === "\\") {
      throw new Error("Archive entry path contains disallowed characters");
    }
  }
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) {
    throw new Error(`Archive entry path "${raw}" is absolute`);
  }
  let cleaned = raw;
  while (cleaned.startsWith("./")) {
    cleaned = cleaned.slice(2);
  }
  if (isDirectory && cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  } else if (!isDirectory && cleaned.endsWith("/")) {
    throw new Error(`Archive regular file "${raw}" has a trailing slash`);
  }
  if (!cleaned) {
    if (isDirectory) return ".";
    throw new Error("Archive entry path resolved to empty");
  }
  const parts = cleaned.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") {
      throw new Error(`Archive entry path "${raw}" contains anomalous segment`);
    }
  }
  return parts.join("/");
}
