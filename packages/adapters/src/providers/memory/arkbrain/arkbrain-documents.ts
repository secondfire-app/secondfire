import { createHash } from "node:crypto";
import { MemoryRevisionConflictError } from "@secondfire/adapter-kit";
import type { ClientErrorKind } from "@secondfire/core";
import { ClientError } from "@secondfire/core";
import * as z from "zod";
import { MemoryStoreUnavailableError } from "../../../memory/secondfire-memory-errors.js";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { currentLabels, readBoth } from "./secondfire-labels.js";

export const arkbrainSensitivity = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
const state = z.enum(["active", "review", "archived"]);
const revision = z.number().int().positive();
const documentRow = z.object({
  id: z.uuid(),
  scope_id: z.uuid(),
  group_id: z.uuid().nullable(),
  parent_id: z.uuid().nullable(),
  audience: z.enum(["team", "person"]),
  author_id: z.uuid().nullable(),
  revision_author_id: z.uuid().nullable(),
  path: z.string(),
  title: z.string(),
  labels: z.array(z.string()).transform(currentLabels),
  metadata: z.record(z.string(), z.unknown()),
  sensitivity: arkbrainSensitivity,
  content_hash: z.string(),
  state,
  revision,
  created_at: z.string(),
  masked: z.boolean(),
});
export const documentContent = documentRow.extend({ body: z.string() });
const handle = z.discriminatedUnion("readable", [
  z.object({
    id: z.uuid(),
    sensitivity: arkbrainSensitivity,
    masked: z.boolean(),
    readable: z.literal(false),
  }),
  z.object({
    id: z.uuid(),
    sensitivity: arkbrainSensitivity,
    masked: z.boolean(),
    readable: z.literal(true),
    content_hash: z.string(),
    revision,
  }),
]);

export const documentIndex = "/v1/documents";
export const documentUrl = (id: string) => `${documentIndex}/${z.uuid().parse(id)}`;
export const privateSpaceMetadata = (spaceId: string) => ({
  koala_space_id: spaceId,
  koala_visibility: "private",
});

export const memoryContentHash = (body: string) => createHash("sha256").update(body).digest("hex");

export const memoryWriteKey = (...parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

const documentRefusal = (kind: ClientErrorKind, message: string, code: string) =>
  new ClientError(kind, message, code, { details: {} });

export function documentError(error: unknown): never {
  if (error instanceof ClientError || error instanceof MemoryRevisionConflictError) throw error;
  if (error instanceof ArkbrainRequestError) {
    if (error.status === 401)
      throw documentRefusal("UNAUTHORIZED", "Your memory access has ended.", "MEMORY_ACCESS_ENDED");
    if (error.status === 404)
      throw documentRefusal(
        "NOT_FOUND",
        "This memory is unavailable.",
        "MEMORY_DOCUMENT_UNAVAILABLE",
      );
    if (error.status === 413) throw memorySizeError();
    switch (error.code) {
      case "revision_conflict":
        throw new MemoryRevisionConflictError();
      case "sensitivity_raised":
        throw documentRefusal(
          "UNPROCESSABLE_CONTENT",
          "Memory was not saved because it contains more sensitive information.",
          "MEMORY_SENSITIVITY_RAISED",
        );
      case "sensitivity_above_clearance":
        throw documentRefusal(
          "UNPROCESSABLE_CONTENT",
          "Your clearance does not allow this memory sensitivity level.",
          "MEMORY_SENSITIVITY_ABOVE_CLEARANCE",
        );
      case "document_too_large":
        throw memorySizeError();
      case "not_editable":
        throw documentRefusal("FORBIDDEN", "You cannot edit this memory.", "MEMORY_NOT_EDITABLE");
      case "review_requires_group":
        throw documentRefusal(
          "UNPROCESSABLE_CONTENT",
          "Memory proposals need a shared group.",
          "MEMORY_REVIEW_REQUIRES_GROUP",
        );
      case "idempotency_conflict":
        throw documentRefusal(
          "CONFLICT",
          "This memory request was already used with different content.",
          "MEMORY_IDEMPOTENCY_CONFLICT",
        );
      case "placeholder_missing":
        throw documentRefusal(
          "BAD_REQUEST",
          "Keep protected placeholders when editing memory.",
          "MEMORY_PLACEHOLDER_MISSING",
        );
    }
  }
  throw new MemoryStoreUnavailableError();
}

function memorySizeError() {
  return new ClientError(
    "BAD_REQUEST",
    "This memory document exceeds the 64 KB limit.",
    "MEMORY_DOCUMENT_TOO_LARGE",
    { details: {} },
  );
}

export async function listDocuments(
  client: ArkbrainClient,
  filters: Record<string, string>,
  protect: (rows: z.infer<typeof documentRow>[]) => Promise<unknown>,
) {
  return readBoth(
    filters.label ? [filters.label] : [],
    ([label]) => listPages(client, label ? { ...filters, label } : filters),
    protect,
  );
}

async function listPages(client: ArkbrainClient, filters: Record<string, string>) {
  const rows: z.infer<typeof documentRow>[] = [];
  const limit = 50;
  for (let offset = 0; ; offset += limit) {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    for (const [key, value] of Object.entries(filters))
      query.append(key === "label" ? "labels" : key, value);
    const page = await client("GET", `${documentIndex}?${query}`, z.array(documentRow));
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

export async function readDocument(client: ArkbrainClient, id: string) {
  try {
    return await client("GET", documentUrl(id), documentContent);
  } catch (error) {
    if (error instanceof ArkbrainRequestError && error.status === 404) return undefined;
    throw error;
  }
}

export async function writeDocument(
  client: ArkbrainClient,
  method: "PUT" | "POST" | "DELETE",
  path: string,
  body?: Record<string, unknown>,
) {
  if (typeof body?.body === "string" && Buffer.byteLength(body.body) > 64 * 1024)
    throw memorySizeError();
  return client(method, path, handle, body);
}

export function markPrivateDocument(
  client: ArkbrainClient,
  head: z.infer<typeof documentContent>,
  spaceId: string,
) {
  return writeDocument(client, "PUT", documentUrl(head.id), {
    expected_revision: head.revision,
    body: head.body,
    labels: head.labels,
    metadata: { ...head.metadata, ...privateSpaceMetadata(spaceId) },
    idempotency_key: memoryWriteKey("mark-private-space", head.id, String(head.revision)),
  });
}
