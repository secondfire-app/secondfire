import { createHash } from "node:crypto";
import type { ComputerFile, ConnectorCall } from "@secondfire/adapter-kit";
import { decodeAttachmentBase64, formatFileSize, isRecord } from "@secondfire/core";
import { withAllowedConnections } from "../../../../integrations/connection-context.js";
import type { RunContext } from "../../../assembly/run-context.js";
import type { ToolCall } from "../../run-tool-gate.js";
import { connectorFileReader } from "../../run-tools-files.js";
import { asRecord } from "../groups.js";

/** A file that leaves with an action. One read from the computer is known by its bytes. */
export interface OutgoingFile {
  name: string;
  size: number;
  sha256?: string;
}

const MAX_BYTES = 50 * 1024 * 1024;

export const listed = (files: readonly OutgoingFile[]) =>
  files.map(({ name, size }) => `${name} (${formatFileSize(size)})`).join(", ");

/** Hands the connector each file it asks for and remembers the very bytes it was given. */
export function rememberingReader(read: (path: string) => Promise<ComputerFile>) {
  const files: OutgoingFile[] = [];
  return {
    files,
    read: async (path: string) => {
      const file = await read(path);
      files.push({
        name: file.name,
        size: file.content.byteLength,
        sha256: createHash("sha256").update(file.content).digest("hex"),
      });
      return file;
    },
  };
}

/** The computer files the call would send, read now. Rejects when one of them cannot be read. */
export async function computerFiles(ctx: RunContext, call: ToolCall, action: ConnectorCall) {
  const { connector, prisma } = ctx.deps;
  if (!connector?.localFiles) return { paths: new Set<string>(), files: [] };
  const reader = rememberingReader(connectorFileReader(ctx, call));
  const context = await withAllowedConnections(prisma, ctx.context);
  const paths = await connector.localFiles(action, { ...context, readComputerFile: reader.read });
  for (const path of paths) await reader.read(path);
  return { paths: new Set(paths), files: reader.files };
}

const CONTENT = ["data", "content", "contentBytes", "content_bytes", "contentBase64"];
/** A place that keeps the file: the server cannot say what is there now. */
const isPlace = (key: string) => /^(?:s3_?key|url|uri|href|link|path|file_?id|id)$/i.test(key);

function ownContent(item: unknown): OutgoingFile | undefined {
  if (!isRecord(item)) return;
  const name = item.filename ?? item.fileName ?? item.file_name ?? item.name;
  const data = CONTENT.map((key) => item[key]).find((value) => typeof value === "string" && value);
  if (typeof name !== "string" || !name.trim() || typeof data !== "string") return;
  if (Object.entries(item).some(([key, value]) => value && isPlace(key))) return;
  try {
    return { name, size: decodeAttachmentBase64(data, MAX_BYTES).byteLength };
  } catch {
    return;
  }
}

/**
 * The attachments an email carries in its own arguments, besides the computer files in `paths`.
 * Undefined when one is only a code or an address: nobody could be told what it is.
 */
export function carriedFiles(
  args: unknown,
  paths: ReadonlySet<string>,
): OutgoingFile[] | undefined {
  const files: OutgoingFile[] = [];
  const walk = (value: unknown, attached: boolean): boolean => {
    if (Array.isArray(value)) return value.every((item) => walk(item, attached));
    if (typeof value === "string" && attached && value.trim() && !paths.has(value)) {
      const record = asRecord(value);
      return Boolean(record) && walk(record, true);
    }
    if (!isRecord(value)) return true;
    if (attached && Object.values(value).some((item) => item)) {
      const file = ownContent(value);
      if (file) files.push(file);
      return Boolean(file);
    }
    return Object.entries(value).every(([key, item]) =>
      walk(item, /attach/i.test(key) || /^s3_?key$/i.test(key)),
    );
  };
  return walk(args, false) ? files : undefined;
}
