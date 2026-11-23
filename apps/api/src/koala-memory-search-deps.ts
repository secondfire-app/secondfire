import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import type { KoalaMemoryIndexDeps, KoalaMemorySearchDeps } from "@rakazo/adapters";
import {
  koalaFingerprintServiceFromEnv,
  koalaGateway,
  koalaIndexMemory,
  koalaMemoryFingerprints,
} from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import {
  koalaMemorySheetSources,
  koalaMemorySheetsPermitted,
} from "./koala-memory-sheets-source.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). What the API hands to the search, to «Chiedi
 * alla memoria» and to the index sweep. Nothing here can stop the API from starting: if the
 * fingerprint service is named but off, slow or refused, the search is by words.
 */
export type KoalaMemorySearchSetup = {
  deps: KoalaMemorySearchDeps;
  /** The agent of «Chiedi alla memoria»: the product's runtime and the person's own model. */
  ask?: {
    runtime: AgentRuntime;
    resolveModel(scope: { userId: string; spaceId: string }): Promise<AgentRunRequest["model"]>;
  };
};

export function koalaMemoryFingerprintsFromEnv(prisma: PrismaClient, env = process.env) {
  try {
    const service = koalaFingerprintServiceFromEnv(env);
    return service ? koalaMemoryFingerprints(koalaGateway(prisma), service) : null;
  } catch (error) {
    getLogger().error("koala memory search: fingerprint service refused, words only", error);
    return null;
  }
}

export function koalaMemorySearchSetup(input: {
  prisma: PrismaClient;
  memorySheets?: { directory: string; spaceId: string };
  ask?: KoalaMemorySearchSetup["ask"];
  env?: NodeJS.ProcessEnv;
}): { search: KoalaMemorySearchSetup; index: KoalaMemoryIndexDeps } | null {
  // The one switch: an installation that names its fingerprint service has the search and its
  // index. Without it nothing is indexed and the «Memoria» page keeps its search of the sheets.
  if (!(input.env ?? process.env).KOALA_FINGERPRINT_URL?.trim()) return null;
  const fingerprints = koalaMemoryFingerprintsFromEnv(input.prisma, input.env);
  const sheets = input.memorySheets;
  return {
    search: {
      deps: {
        prisma: input.prisma,
        fingerprints,
        sheets: sheets
          ? {
              spaceId: sheets.spaceId,
              permitted: koalaMemorySheetsPermitted(input.prisma, sheets.directory),
            }
          : null,
      },
      ...(input.ask ? { ask: input.ask } : {}),
    },
    index: {
      prisma: input.prisma,
      fingerprints,
      sheets: sheets
        ? { spaceId: sheets.spaceId, list: () => koalaMemorySheetSources(sheets.directory) }
        : null,
    },
  };
}

export const KOALA_MEMORY_INDEX_SWEEP_MS = 60_000;

/**
 * The index sweep as background work of the API, where the sheets' folder is: one pass a
 * minute, never two at a time. Two API processes may both run it: a place is written once
 * (the index's own unique key), so the second writes nothing.
 */
export function startKoalaMemoryIndexSweep(
  deps: KoalaMemoryIndexDeps,
  every = KOALA_MEMORY_INDEX_SWEEP_MS,
) {
  let running: Promise<unknown> | undefined;
  let stopped = false;
  const pass = () => {
    if (running || stopped) return;
    running = koalaIndexMemory(deps)
      .catch((error) => getLogger().error("koala memory index sweep failed", error))
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(pass, every);
  timer.unref();
  // The first pass soon after the start, without holding the start back.
  const first = setTimeout(pass, 5_000);
  first.unref();
  return async () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(first);
    await running;
  };
}
