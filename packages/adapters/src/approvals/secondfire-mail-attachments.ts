import type { Actor, HomeMail } from "@secondfire/contracts";
import {
  decodeAttachmentBase64,
  inferAttachmentMimeType,
  isRecord,
  isStaticPng,
} from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { savedMailForReview } from "../mcp/secondfire-gmail-send.js";

import { pdfPages } from "./secondfire-pdf-pages.js";

type Attachment = HomeMail["attachments"][number];
const MAX_PREVIEW_BYTES = 6 * 1024 * 1024;
const CONTENT_FIELDS = new Set(["filename", "fileName", "data", "mimeType", "contentType"]);

/** Only self-contained bytes of a known display format. No lookup by file name, path or URL. */
function documentBytes(
  item: Record<string, unknown>,
  mimeType: string | undefined,
  remaining: number,
) {
  if (
    typeof item.data !== "string" ||
    !item.data ||
    !remaining ||
    !mimeType ||
    !["application/pdf", "image/png", "image/jpeg"].includes(mimeType) ||
    [item.mimeType, item.contentType].some((type) => type !== undefined && type !== mimeType) ||
    Object.keys(item).some((key) => !CONTENT_FIELDS.has(key)) ||
    (item.fileName !== undefined && item.filename !== undefined && item.fileName !== item.filename)
  )
    return;
  let bytes: Buffer;
  try {
    const data = decodeAttachmentBase64(item.data, remaining);
    bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  } catch {
    return;
  }
  if (
    (mimeType === "application/pdf" &&
      /^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString("latin1")) &&
      /%%EOF\s*$/.test(bytes.subarray(-128).toString("latin1"))) ||
    (mimeType === "image/png" && isStaticPng(bytes)) ||
    (mimeType === "image/jpeg" &&
      bytes[0] === 255 &&
      bytes[1] === 216 &&
      bytes[2] === 255 &&
      bytes.at(-2) === 255 &&
      bytes.at(-1) === 217)
  )
    return { type: mimeType, bytes } as const;
}

/** Bounded display fields only. Other options on the saved tool call stay on the server. */
export function mailAttachments(items: readonly unknown[], preview: number | undefined) {
  const files: Attachment[] = [];
  let remaining = MAX_PREVIEW_BYTES;
  for (const [index, item] of items.entries()) {
    if (!isRecord(item)) return;
    const name = item.filename ?? item.fileName;
    if (typeof name !== "string" || !name.trim()) return;
    const reported = item.mimeType ?? item.contentType;
    const mimeType =
      inferAttachmentMimeType(name, typeof reported === "string" ? reported : undefined) ??
      undefined;
    const file: Attachment = { name, mimeType };
    const doc = documentBytes(item, mimeType, remaining);
    if (doc) {
      remaining -= doc.bytes.length;
      file.previewable = true;
      if (doc.type === "application/pdf") file.pages = pdfPages(doc.bytes);
      if (index === preview)
        file.preview = { type: doc.type, base64: doc.bytes.toString("base64") };
    }
    files.push(file);
  }
  return files;
}

export async function reviewedMail(
  prisma: Pick<PrismaClient, "user" | "mcpServer">,
  actor: Pick<Actor, "userId" | "spaceId">,
  botId: string,
  request: unknown,
  detail: string,
  preview?: number,
): Promise<HomeMail | null> {
  const saved = await savedMailForReview(prisma, actor, botId, request, detail);
  if (!saved) return null;
  const attachments = mailAttachments(saved.attachments, preview);
  if (!attachments) return null;
  const { to, cc, bcc, subject, body, reply, html } = saved;
  return { to, cc, bcc, subject, body, reply, html, attachments, account: saved.account };
}
