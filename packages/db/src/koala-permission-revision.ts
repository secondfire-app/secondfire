import { AsyncLocalStorage } from "node:async_hooks";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

const attempts = new AsyncLocalStorage<{ revision: string; verify: () => Promise<void> }>();
/** Capture the office revision alongside the assembled, encrypted turn. */
export function currentKoalaRunPermissionRevision() {
  return attempts.getStore()?.revision;
}

/** Older saved prompts have no verifiable audience. Ask for a new turn before using their contents. */
export function assertKoalaCheckpointRevision(saved: unknown) {
  const active = attempts.getStore();
  if (active && saved !== active.revision)
    throw new ClientError(
      "FORBIDDEN",
      "I permessi del turno sospeso non sono più verificabili. Avvia un nuovo turno.",
    );
}
export async function assertKoalaRunPermissionsCurrent() {
  await attempts.getStore()?.verify();
}

export async function withKoalaRunPermissions<T>(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  work: () => Promise<T>,
) {
  const read = () =>
    runAsSystem(
      "read the office permission revision before using an assembled context",
      async () => {
        const [row] = await db.$queryRaw<
          { revision: bigint }[]
        >`SELECT revision FROM koala_permission_revisions WHERE "spaceId"=${spaceId}`;
        return row?.revision ?? 0n;
      },
    );
  const revision = await read();
  return attempts.run(
    {
      revision: revision.toString(),
      verify: async () => {
        if ((await read()) !== revision)
          throw new ClientError(
            "FORBIDDEN",
            "I permessi sono cambiati durante il lavoro. Avvia un nuovo turno per usare i permessi aggiornati.",
          );
      },
    },
    work,
  );
}
