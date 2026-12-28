import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { redactSecrets } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { recordAuditEvent, runAsTenant } from "@secondfire/db";
import type { DataLevel, PilotActor } from "../data-levels.js";
import { programWorkNoncePrefix } from "../program-keys.js";
import type { AgentMemoryScope } from "./search-service.js";
import { openMemorySource, searchMemory } from "./search-service.js";
import {
  memoryOpenInput,
  memorySearchInput,
  memoryTurnTools,
  openSourceTool,
  searchMemoryTool,
} from "./turn-tools.tool-definition.js";

export function pilotMemoryRunAllowed(
  prisma: PrismaClient,
  actor: PilotActor,
  request: AgentRunRequest,
) {
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM runs r JOIN threads t ON t.id = r."threadId"
        JOIN spaces s ON s.id = r."spaceId"
        WHERE r.id = ${request.runId} AND r."userId" = ${actor.userId}
          AND r."spaceId" = ${actor.spaceId} AND t.id = ${request.threadId}
          AND s."isDefault" AND secondfire_pilot_insider(s.id)
          AND t."externalConversationId" IS NULL AND t."groupId" IS NULL
          AND (
            (r.trigger = 'user' AND EXISTS (
              SELECT 1 FROM messages m
              WHERE m.id = r."sourceMessageId" AND m."threadId" = t.id
                AND m.role = 'user' AND m."authorUserId" = r."userId"
                AND NOT starts_with(COALESCE(m."clientNonce", ''), ${programWorkNoncePrefix})
            ))
            OR (r.trigger = 'routine' AND EXISTS (
              SELECT 1 FROM routines j WHERE j.id = r."routineId"
                AND j."spaceId" = r."spaceId" AND j."userId" = r."userId"
            ))
          )
      ) AS allowed
    `;
    return row?.allowed === true;
  });
}

export function withMemoryTurnTools(
  prisma: PrismaClient,
  request: AgentRunRequest,
  access?: {
    actor: PilotActor;
    scope: () => Promise<AgentMemoryScope | null>;
    onRead?: (level: DataLevel, version?: string) => string | undefined;
    signal?: AbortSignal;
  },
): AgentRunRequest {
  const tools = request.tools.filter(
    ({ name }) => name !== searchMemoryTool && name !== openSourceTool,
  );
  if (!access) return { ...request, tools };
  const { actor } = access;
  const found = new Set<string>();
  const redact = (text: string) => redactSecrets(text, request.secrets ?? []);
  const audit = (action: string, outcome: "success" | "denied") =>
    recordAuditEvent({
      action,
      outcome,
      actor: { type: "user", id: actor.userId },
      spaceId: actor.spaceId,
      threadId: request.threadId,
      runId: request.runId,
    });

  return {
    ...request,
    tools: [...tools, ...memoryTurnTools],
    async executeTool(name, args, ...rest) {
      if (name !== searchMemoryTool && name !== openSourceTool)
        return request.executeTool?.(name, args, ...rest);
      access.signal?.throwIfAborted();
      const scope = await access.scope();
      if (!scope) return { error: "Memoria non disponibile per questo turno." };

      if (name === searchMemoryTool) {
        const input = memorySearchInput.safeParse(args);
        if (!input.success) return { error: "Indica le parole da cercare in domanda." };
        const sources = await runAsTenant(actor, () =>
          searchMemory(prisma, actor, redact(input.data.domanda), scope),
        );
        const fonti = sources.map((source) => {
          found.add(source.id);
          access.onRead?.(source.level ?? "privato");
          return {
            fonte: source.id,
            titolo: redact(source.title),
            tipo: source.kind,
            estratto: redact(source.body.slice(0, 240)),
          };
        });
        await audit("secondfire.memory.search", "success");
        return { fonti };
      }

      const input = memoryOpenInput.safeParse(args);
      const source =
        input.success && found.has(input.data.fonte)
          ? await runAsTenant(actor, () => openMemorySource(prisma, actor, scope, input.data.fonte))
          : undefined;
      if (!source) {
        await audit("secondfire.memory.open", "denied");
        return { error: "Fonte non disponibile." };
      }
      const citazione = access.onRead?.(
        source.level ?? "privato",
        "sourceVersion" in source && source.sourceVersion ? source.id : undefined,
      );
      await audit("secondfire.memory.open", "success");
      return {
        fonte: source.id,
        titolo: redact(source.title),
        testo: redact(source.body.slice(0, 8000)),
        citazione,
      };
    },
  };
}
