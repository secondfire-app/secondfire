import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntime } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { recordUsage, runAsTenant } from "@secondfire/db";
import { assertPilotThreadExportAllowed } from "@secondfire/secondfire/data-levels";
import { reviewInstructions } from "./secondfire-review.prompt.js";

type Owner = { userId: string; spaceId: string; botId: string; threadId: string };
export function phoneReviewer(
  prisma: PrismaClient,
  get: () => {
    runtime: AgentRuntime;
    resolveModel: (scope: Omit<Owner, "threadId">) => Promise<AgentRunRequest["model"]>;
  },
) {
  return (owner: Owner, input: { kind: keyof typeof reviewInstructions }, signal: AbortSignal) => {
    const { userId, spaceId, botId, threadId } = owner;
    const scope = { userId, spaceId, botId };
    return runAsTenant({ userId, spaceId }, async () => {
      await assertPilotThreadExportAllowed(prisma, { userId, spaceId }, threadId);
      const { runtime, resolveModel } = get();
      const model = await resolveModel(scope);
      if (
        !model.connectionId ||
        !["subscription", "api_key", "custom_endpoint"].includes(model.billing ?? "") ||
        model.provider === "scripted"
      )
        return input.kind === "suppression" ? "unchecked" : "";
      signal.throwIfAborted();
      const id = randomUUID();
      const record: NonNullable<AgentRunRequest["onUsage"]> = async (event) => {
        await recordUsage(prisma, event, { ...scope, operationId: id, operationKind: "setup" });
      };
      let result = "";
      for await (const event of runtime.run(
        {
          botId,
          threadId: id,
          runId: id,
          usageOperationKind: "setup",
          onUsage: record,
          prompt: JSON.stringify(input),
          instructions: reviewInstructions[input.kind],
          history: [],
          tools: [],
          model: { ...model, fixedPersonalConnection: true, thinkingLevel: "off" },
          allowSilentEmpty: true,
        },
        { ...scope, operationId: id, traceId: id, signal },
      )) {
        if (event.type === "usage" && !event.accounted) await record(event);
        if (event.type === "done") result = event.text?.trim() ?? "";
      }
      return input.kind === "suppression" && result === "unchecked" ? "unclear" : result;
    });
  };
}
