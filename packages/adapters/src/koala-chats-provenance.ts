import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { KoalaChatFeature } from "@rakazo/contracts";
import { koalaRecordChatFeatures } from "@rakazo/db";
import { koalaToolCategory } from "./koala-access-tool-policy.js";
import type { RunContext } from "./runs/assembly/run-context.js";

export function koalaChatToolFeatures(
  name: string,
  args: Record<string, unknown>,
  tool?: ConnectorTool,
): KoalaChatFeature[] {
  const category = koalaToolCategory(name, tool, args);
  const features: KoalaChatFeature[] = [];
  if (category !== "read" && category !== "draft") features.push("actions");
  if (category === "email") features.push("email");
  if (category === "file") features.push("files");
  // Computer tools can also mutate mail and files; stage 1 requires all three boundaries.
  if (category === "computer") features.push("computer", "email", "files");
  if (
    [
      "recall_memory",
      "reflect_memory",
      "save_memory",
      "save_shared_memory",
      "delete_shared_memory",
      "remember",
      "forget_memory",
      // Koala fork, memoria: ricerca unica: they read memory and other chats.
      "cerca_memoria",
      "apri_fonte",
      // Koala fork, memoria: lo scrittore unico: what the agent asks to keep.
      "nota_per_la_memoria",
    ].includes(name)
  )
    features.push("memory");
  if (
    [
      "search_history",
      "read_history",
      "task_catalog",
      "board_tickets",
      "ticket_get",
      "schedule_list",
      "cerca_memoria",
      "apri_fonte",
    ].includes(name)
  )
    features.push("activity");
  return features;
}

export function koalaRecordChatTool(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  tool?: ConnectorTool,
) {
  return koalaRecordChatFeatures(ctx.deps.prisma, ctx.run, koalaChatToolFeatures(name, args, tool));
}
