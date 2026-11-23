import type { KoalaMemoryIndexDeps, KoalaMemoryIndexReport } from "@rakazo/adapters";
import { koalaForgetMemorySearchCache, koalaIndexSpaceMemory } from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { koalaMemoryIndexCounts, koalaResetMemoryIndex, runAsSystem } from "@rakazo/db";
import { koalaMemorySearchSetup } from "./koala-memory-search-deps.js";

/**
 * Koala fork, memoria: ricerca unica. The operator's command over the index of the memory
 * (cli/koala-memory-index.ts). It says counts per space and per deposit, never a content.
 */
export const KOALA_MEMORY_INDEX_USAGE = `Uso:
  koala-memory-index.js --anteprima [--spazio <id>]   conta che cosa scriverebbe e toglierebbe; non scrive niente
  koala-memory-index.js --esegui [--spazio <id>]      indicizza finché non resta niente da fare
  koala-memory-index.js --stato [--spazio <id>]       posti, pezzi e impronte per deposito
  koala-memory-index.js --rifai --spazio <id>         dimentica l'indice di quello spazio e lo ricostruisce
`;

const line = (report: KoalaMemoryIndexReport) =>
  `${report.spaceId}: ${Object.entries(report.deposits)
    .map(([deposit, count]) => `${deposit} +${count.written} -${count.removed}`)
    .join(
      ", ",
    )}; impronte calcolate ${report.fingerprints.computed}, in attesa ${report.fingerprints.waiting}, servizio ${report.fingerprints.service}${report.more ? "; altri messaggi da leggere" : ""}`;

export async function runKoalaMemoryIndexCommand(
  input: {
    prisma: PrismaClient;
    memorySheets?: { directory: string; spaceId: string };
    /** For tests: the index dependencies, instead of the ones read from the settings. */
    index?: KoalaMemoryIndexDeps;
    env?: NodeJS.ProcessEnv;
  },
  args: readonly string[],
  out: (line: string) => void,
): Promise<{ code: number; err: string[] }> {
  const has = (name: string) => args.includes(name);
  const at = args.indexOf("--spazio");
  const only = at >= 0 ? args[at + 1] : undefined;
  if (at >= 0 && !only) return { code: 2, err: [KOALA_MEMORY_INDEX_USAGE] };
  const deps =
    input.index ??
    koalaMemorySearchSetup({
      prisma: input.prisma,
      memorySheets: input.memorySheets,
      env: input.env,
    })?.index;
  if (!deps)
    return {
      code: 2,
      err: [
        "KOALA_FINGERPRINT_URL non è impostato: in questa installazione la ricerca nella memoria è spenta.",
      ],
    };
  const spaces = only
    ? [only]
    : (
        await runAsSystem("koala memory index command: every space", () =>
          input.prisma.space.findMany({ select: { id: true }, orderBy: { id: "asc" } }),
        )
      ).map((space) => space.id);

  if (has("--stato")) {
    for (const spaceId of spaces) {
      const counts = await koalaMemoryIndexCounts(input.prisma, spaceId);
      if (!counts.length && !only) continue;
      out(
        `${spaceId}: ${counts.map((row) => `${row.deposit} ${row.places} posti, ${row.pieces} pezzi, ${row.fingerprints} impronte`).join("; ") || "indice vuoto"}`,
      );
    }
    return { code: 0, err: [] };
  }
  if (has("--rifai")) {
    if (!only)
      return {
        code: 2,
        err: ["--rifai vuole --spazio <id>: si ricostruisce uno spazio alla volta."],
      };
    const removed = await koalaResetMemoryIndex(input.prisma, only);
    koalaForgetMemorySearchCache(input.prisma);
    out(`${only}: indice dimenticato (${removed} pezzi). Le fonti non sono state toccate.`);
  }
  const apply = has("--esegui") || has("--rifai");
  let failed = false;
  for (const spaceId of spaces) {
    if (!apply) {
      // A preview counts every message still to read, however many.
      const report = await koalaIndexSpaceMemory(deps, spaceId, {
        apply: false,
        messages: Number.MAX_SAFE_INTEGER,
      });
      const todo = Object.values(report.deposits).some((count) => count.written || count.removed);
      if (todo || report.fingerprints.waiting || only) out(`anteprima ${line(report)}`);
      continue;
    }
    for (;;) {
      const report = await koalaIndexSpaceMemory(deps, spaceId);
      const did = Object.values(report.deposits).some((count) => count.written || count.removed);
      if (did || report.fingerprints.computed || report.fingerprints.waiting || only)
        out(line(report));
      if (report.fingerprints.waiting && report.fingerprints.service !== "acceso") {
        failed = true;
        out(
          `${spaceId}: il servizio delle impronte è ${report.fingerprints.service}: i pezzi sono scritti e cercabili per parole; le impronte si calcolano alla prossima passata.`,
        );
        break;
      }
      if (!report.more && !report.fingerprints.waiting) break;
    }
  }
  return { code: failed ? 1 : 0, err: [] };
}
