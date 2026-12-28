import { arkbrainArchive } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { RouterDeps } from "../router.js";
import { zipStream } from "./account-export.js";

const encoder = new TextEncoder();
const readme =
  "Archivio della memoria di Secondfire\n\n" +
  "I file JSON sono le esportazioni restituite da Arkbrain. " +
  "Nell’archivio dell’organizzazione, spaces contiene i dati degli spazi e people quelli delle persone. " +
  "Nell’archivio personale, person.json contiene i dati della persona che ha richiesto il download. " +
  "Le esportazioni possono contenere dati riservati. Custodisci il file in un luogo sicuro.\n";

export async function downloadSecondfireMemoryArchive(
  deps: RouterDeps,
  actor: Actor,
  scope: "organization" | "person",
  signal: AbortSignal,
) {
  const records = await arkbrainArchive(deps, actor, scope, signal);
  return zipSecondfireMemoryArchive(records, scope, signal);
}

export async function zipSecondfireMemoryArchive(
  records: AsyncGenerator<{ path: string; data: unknown }>,
  scope: "organization" | "person",
  signal: AbortSignal,
) {
  const first = await records.next();
  async function* files() {
    try {
      yield { path: "LEGGIMI.txt", data: [encoder.encode(readme)] };
      if (!first.done)
        yield { path: first.value.path, data: [encoder.encode(JSON.stringify(first.value.data))] };
      for await (const { path, data } of records)
        yield { path, data: [encoder.encode(JSON.stringify(data))] };
    } finally {
      await records.return(undefined);
    }
  }
  return new Response(zipStream(files(), { signal, event: "secondfire.memory.archive" }), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="secondfire-memory-${scope}.zip"`,
    },
  });
}
