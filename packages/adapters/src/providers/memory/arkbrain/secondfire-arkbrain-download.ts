import { ClientError } from "@secondfire/core";
import { runAsSystem } from "@secondfire/db";
import * as z from "zod";
import { MemoryStoreUnavailableError } from "../../../memory/secondfire-memory-errors.js";
import {
  adminClient,
  groupExportPath,
  personExportPath,
  readMemoryDirectory,
} from "./arkbrain-memory-transition.js";
import type { MemoryDependencies } from "./organization-memory.js";
import { readMemoryConnection } from "./organization-memory.js";
import { ownerOrganization } from "./organization-memory-settings.js";

const exportData = z.object({ data: z.record(z.string(), z.unknown()) }).passthrough();
type Actor = { spaceId: string; userId: string };

export async function arkbrainArchive(
  deps: MemoryDependencies,
  actor: Actor,
  scope: "organization" | "person",
  signal: AbortSignal,
) {
  const { prisma } = deps;
  const organization = async () => {
    if (scope === "organization") return ownerOrganization(prisma, actor);
    const [row] = await prisma.$queryRaw<{ id: string }[]>`
      SELECT s."organizationId" AS id FROM spaces s
      WHERE s.id = ${actor.spaceId}
        AND secondfire_memory_role(s.id, ${actor.userId}) IN ('member', 'manager')
    `;
    if (!row) throw new ClientError("FORBIDDEN", "Personal memory is unavailable.");
    return row.id;
  };
  const { connection, paths } = await runAsSystem("authorize the Arkbrain archive", async () => {
    const org = await organization();
    const connection = await readMemoryConnection(prisma, org);
    if (connection?.status !== "active")
      throw new ClientError("NOT_FOUND", "Organization memory is not connected.");
    if (scope === "person") {
      const [person] = await prisma.$queryRaw<{ id: string }[]>`
        SELECT remote_id AS id FROM secondfire_organization_memory_links
        WHERE organization_id = ${org} AND space_id = '' AND kind = 'person'
          AND user_id = ${actor.userId} AND remote_id IS NOT NULL
      `;
      if (!person) throw new ClientError("NOT_FOUND", "Personal memory is unavailable.");
      return {
        connection,
        paths: [{ path: "person.json", endpoint: personExportPath(person.id) }],
      };
    }
    const directory = await readMemoryDirectory(prisma, org);
    return {
      connection,
      paths: [
        ...[...directory.groups.values()].map(({ remote_id }) => ({
          path: `spaces/${remote_id}.json`,
          endpoint: groupExportPath(remote_id),
        })),
        ...[...directory.people.values()].map(({ remote_id }) => ({
          path: `people/${remote_id}.json`,
          endpoint: personExportPath(remote_id),
        })),
      ],
    };
  });

  // Establish the credential before a ZIP response starts. Read one export at a time.
  const client = await runAsSystem("load the authorized memory archive credential", () =>
    adminClient(deps, connection, signal),
  );
  return (async function* () {
    for (const { path, endpoint } of paths) {
      signal.throwIfAborted();
      const data = await runAsSystem("export the authorized Arkbrain record", async () => {
        const org = await organization();
        const current = await readMemoryConnection(prisma, org);
        if (
          org !== connection.organization_id ||
          current?.status !== "active" ||
          current.secret_id !== connection.secret_id
        )
          throw new MemoryStoreUnavailableError();
        try {
          return await client("GET", endpoint, exportData);
        } catch {
          throw new MemoryStoreUnavailableError();
        }
      });
      yield { path, data };
    }
  })();
}
