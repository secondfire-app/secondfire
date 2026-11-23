import type { ConnectorTool } from "@rakazo/adapter-kit";
import { KOALA_MEMORY_OPEN_TOOL, KOALA_MEMORY_SEARCH_TOOL } from "@rakazo/contracts";
import { koalaRaiseRunLevel } from "@rakazo/db";
import { redactConnectorPayload } from "./integrations/connector-safety.js";
import {
  koalaFingerprintServiceFromEnv,
  koalaMemoryFingerprints,
} from "./koala-fingerprint-service.js";
import { koalaMemoryToolbox, koalaMemoryTools } from "./koala-memory-ask.js";
import type { KoalaMemorySearchDeps } from "./koala-memory-search.js";
import { koalaOpenMemorySource } from "./koala-memory-search.js";
import { koalaGateway } from "./koala-model-gateway.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). The same two tools of «Chiedi alla memoria»
 * for the agents in the chats: `cerca_memoria` searches every deposit by words and by meaning,
 * `apri_fonte` opens one place. They always work with the permissions of the person the agent
 * is working for: what that person cannot read, the agent does not find.
 *
 * Only in a turn a person asked for directly in the app, like `search_history` over the
 * person's other chats: a routine, a webhook, an email, another agent, or a turn that received
 * outside text has nobody whose permissions to use, and gets a refusal. `search_history` stays.
 */
export const koalaMemoryToolDefinitions: ConnectorTool[] = koalaMemoryTools("dopo");

/** The search of the memory is on in this installation: its fingerprint service is named. */
export function koalaMemorySearchOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.KOALA_FINGERPRINT_URL?.trim());
}

const NOT_FOR_THIS_TURN =
  "La memoria si cerca solo quando una persona ti scrive direttamente nell'app: valgono i suoi permessi. In questo turno non c'è una persona per cui cercare.";

let service: ReturnType<typeof koalaFingerprintServiceFromEnv> | undefined;
function searchDeps(ctx: RunContext): KoalaMemorySearchDeps {
  try {
    service ??= koalaFingerprintServiceFromEnv();
  } catch {
    // A refused service leaves the search by words.
    service = null;
  }
  const sheetsSpace = process.env.KOALA_MEMORY_SPACE_ID?.trim();
  return {
    prisma: ctx.deps.prisma,
    fingerprints: service ? koalaMemoryFingerprints(koalaGateway(ctx.deps.prisma), service) : null,
    // The worker has no sheets' folder: the folder rule of the database decides on its own.
    sheets: sheetsSpace ? { spaceId: sheetsSpace } : null,
  };
}

/** Whose permissions the tools use, or null when this turn has nobody. */
async function person(ctx: RunContext) {
  if (!ctx.source.myChatsAllowed || ctx.source.koalaAddedAgent) return null;
  // Channel or webhook text claimed mid-turn revokes the grant for the rest of the run.
  if (await ctx.trust.receivedOutsideMessage()) return null;
  return { spaceId: ctx.run.spaceId, userId: ctx.run.userId, botId: ctx.run.botId };
}

export const koalaMemoryToolHandlers: ToolHandlers = {
  async [KOALA_MEMORY_SEARCH_TOOL](ctx, call) {
    const actor = await person(ctx);
    if (!actor) return call.finish({ error: NOT_FOR_THIS_TURN });
    if (typeof call.args.domanda !== "string" || !call.args.domanda.trim())
      return call.finish({ error: "Scrivi in «domanda» le parole da cercare." });
    const deps = searchDeps(ctx);
    const threads = new Set<string>();
    const found = await koalaMemoryToolbox(deps, actor, {
      onSearch: (result) => {
        for (const source of result.sources)
          if (source.link.kind === "message") threads.add(source.link.threadId);
      },
    }).cerca(call.args);
    await raiseLevel(ctx, threads);
    return call.finish(redactConnectorPayload(found, ctx.secrets));
  },
  async [KOALA_MEMORY_OPEN_TOOL](ctx, call) {
    const actor = await person(ctx);
    if (!actor) return call.finish({ error: NOT_FOR_THIS_TURN });
    const deps = searchDeps(ctx);
    const opened = await koalaMemoryToolbox(deps, actor).apri(call.args);
    if (!("errore" in opened)) {
      const source = await koalaOpenMemorySource(deps, actor, opened.fonte, {
        before: 0,
        after: 0,
      });
      if (source?.link.kind === "message") await raiseLevel(ctx, new Set([source.link.threadId]));
    }
    return call.finish(redactConnectorPayload(opened, ctx.secrets));
  },
};

/**
 * Livelli: another chat's words reached this run. The run, and every later call of its chat,
 * carries the level of those chats' files from now on (raised, never lowered), as with history.
 */
async function raiseLevel(ctx: RunContext, threads: ReadonlySet<string>) {
  const own = ctx.source.conversationThreadId ?? ctx.run.threadId;
  const threadIds = [...threads].filter((id) => id !== own);
  if (threadIds.length) await koalaRaiseRunLevel(ctx.deps.prisma, ctx.run, { threadIds });
}
