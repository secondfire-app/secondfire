import type { SecretStore } from "@rakazo/adapter-kit";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import type { OrganizationMemoryResolver } from "@rakazo/secondfire/memory/arkbrain-secondfire-memory";
import {
  markRestrictedMemory,
  markRestrictedMemoryWrite,
} from "@rakazo/secondfire/memory/restricted-memory";
import * as z from "zod";
import { MemoryTransferInProgressError } from "../../../memory/secondfire-memory-errors.js";
import { withArkbrainAccess } from "./arkbrain-access.js";
import {
  arkbrainSensitivity,
  documentContent,
  documentError,
  documentIndex,
  documentUrl,
  listDocuments,
  markPrivateDocument,
  memoryContentHash,
  privateSpaceMetadata,
  readDocument,
  writeDocument,
} from "./arkbrain-documents.js";
import { spaceMemoryConnection } from "./organization-memory.js";
import { currentLabels, readBoth } from "./secondfire-labels.js";

const searchResults = z.array(
  z.object({
    id: z.uuid(),
    score: z.number(),
    title: z.string(),
    text: z.string(),
    sensitivity: arkbrainSensitivity,
  }),
);

export function organizationDocuments(
  prisma: PrismaClient,
  secrets: Pick<SecretStore, "load">,
): OrganizationMemoryResolver {
  return async (context, operation, writing) => {
    const connection = await spaceMemoryConnection(prisma, context.spaceId);
    if (!connection) return undefined;
    if (writing && connection.status !== "active") throw new MemoryTransferInProgressError();
    async function protect<T extends { sensitivity: number }>(rows: T[]) {
      if (context.runId) await markRestrictedMemory(prisma, context, rows);
      return rows;
    }
    try {
      return {
        value: await withArkbrainAccess(
          prisma,
          secrets,
          connection,
          context,
          context.runId ? "agent" : "human",
          (access, client) =>
            operation({
              groupScope: access.group_scope,
              personScope: access.person_scope,
              remoteSpaceId: access.remote_space_id,
              personId: access.person_id,
              manager: access.role === "manager",
              list: async (filters) => protect(await listDocuments(client, filters)),
              get: async (id) => {
                const row = await readDocument(client, id);
                if (row) await protect([row]);
                return row;
              },
              history: async (id, before) =>
                protect(
                  await client(
                    "GET",
                    `${documentUrl(id)}/revisions?limit=8${before === undefined ? "" : `&before_revision=${before}`}`,
                    z.array(documentContent),
                  ),
                ),
              write: async (path, body, method = "PUT") => {
                const current =
                  path && method === "PUT" ? await readDocument(client, path) : undefined;
                if (current) await protect([current]);
                if (method === "PUT") {
                  const labels = body.labels ?? current?.labels;
                  if (Array.isArray(labels)) body = { ...body, labels: currentLabels(labels) };
                }
                const marker =
                  body.audience === "person" || current?.audience === "person"
                    ? privateSpaceMetadata(context.spaceId)
                    : undefined;
                const saved = await writeDocument(
                  client,
                  method,
                  path ? `${documentIndex}/${path}` : documentIndex,
                  marker
                    ? {
                        ...body,
                        metadata: { ...current?.metadata, ...(body.metadata as object), ...marker },
                      }
                    : body,
                );
                await markRestrictedMemoryWrite(prisma, context, saved);
                if (saved.readable && typeof body.body === "string") {
                  const [written] = saved.masked
                    ? await client(
                        "GET",
                        `${documentUrl(saved.id)}/revisions?before_revision=${saved.revision + 1}&limit=1`,
                        z.array(documentContent),
                      )
                    : [];
                  if (written) await protect([written]);
                  if (
                    (saved.masked && written?.revision !== saved.revision) ||
                    memoryContentHash(written?.body ?? body.body) !== saved.content_hash
                  )
                    throw new MemoryRevisionConflictError();
                }
                if (saved.readable && method === "POST" && path.endsWith("/restore")) {
                  const head = await readDocument(client, saved.id);
                  if (head) await protect([head]);
                  if (
                    head?.audience === "person" &&
                    (head.metadata.koala_space_id !== context.spaceId ||
                      head.metadata.koala_visibility !== "private")
                  ) {
                    if (head.revision !== saved.revision) throw new MemoryRevisionConflictError();
                    // Arkbrain restores the older revision's metadata along with its body.
                    return markPrivateDocument(client, head, context.spaceId);
                  }
                }
                return saved;
              },
              archive: (id, revision) =>
                writeDocument(client, "DELETE", `${documentUrl(id)}?expected_revision=${revision}`),
              search: async (query, label) => {
                if (!query.trim()) return [];
                return protect(
                  await readBoth(
                    [label],
                    (labels) =>
                      client("POST", "/v1/search", searchResults, {
                        query: [...query].slice(0, 3200).join(""),
                        limit: 5,
                        targets: ["documents"],
                        scope_id: access.group_scope,
                        labels,
                      }),
                    { score: (row) => row.score, limit: 5 },
                  ),
                );
              },
            }),
          writing,
        ),
      };
    } catch (error) {
      try {
        documentError(error);
      } catch (mapped) {
        if (mapped instanceof MemoryRevisionConflictError)
          throw new ClientError("CONFLICT", mapped.message, "MEMORY_REVISION_CONFLICT", {
            details: {},
          });
        throw mapped;
      }
    }
  };
}
