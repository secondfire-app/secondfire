import type { SecretStore } from "@rakazo/adapter-kit";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import type { OrganizationMemoryResolver } from "@rakazo/koala-pilot/memory/arkbrain-koala-memory";
import { markRestrictedMemory } from "@rakazo/koala-pilot/memory/restricted-memory";
import * as z from "zod";
import { MemoryTransferInProgressError } from "../../../memory/koala-memory-errors.js";
import { withArkbrainAccess } from "./arkbrain-access.js";
import {
  arkbrainSensitivity,
  documentContent,
  documentError,
  documentIndex,
  documentUrl,
  listDocuments,
  readDocument,
  writeDocument,
} from "./arkbrain-documents.js";
import { spaceMemoryConnection } from "./organization-memory.js";

const searchResults = z.array(
  z.object({
    id: z.uuid(),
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
              write: (path, body, method = "PUT") =>
                writeDocument(
                  client,
                  method,
                  path ? `${documentIndex}/${path}` : documentIndex,
                  body,
                ),
              archive: (id, revision) =>
                writeDocument(client, "DELETE", `${documentUrl(id)}?expected_revision=${revision}`),
              search: async (query, label) => {
                if (!query.trim()) return [];
                return protect(
                  await client("POST", "/v1/search", searchResults, {
                    query: [...query].slice(0, 3200).join(""),
                    limit: 5,
                    targets: ["documents"],
                    scope_id: access.group_scope,
                    labels: [label],
                  }),
                );
              },
            }),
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
