import type { AdapterContext, MemoryStore } from "@rakazo/adapter-kit";
import { SPACE_RULES_PATH } from "@rakazo/contracts";
import type { MemoryPromptDocument } from "./memory-context.prompt.js";
import { AGENT_MEMORY_MAX_BYTES, buildAgentMemoryPrompt } from "./memory-context.prompt.js";

export async function loadAgentMemoryContext(
  memory: MemoryStore,
  botId: string,
  context: AdapterContext,
  maxBytes = AGENT_MEMORY_MAX_BYTES,
): Promise<string | undefined> {
  const documents = await readAgentMemory(memory, botId, context);
  return buildAgentMemoryPrompt(documents, maxBytes).text;
}

/** The bot's own memory plus the user's, in the shape the prompt builder reads. */
export async function readAgentMemory(
  memory: MemoryStore,
  botId: string | undefined,
  context: AdapterContext,
): Promise<MemoryPromptDocument[]> {
  const [botMemory, userMemory] = await Promise.all([
    botId ? memory.read({ scope: "bot", botId }, context) : Promise.resolve({ documents: [] }),
    memory.read({ scope: "user" }, context),
  ]);
  return [
    ...botMemory.documents.map((document) => ({ ...document, scope: "bot" as const })),
    ...userMemory.documents.map((document) => ({ ...document, scope: "user" as const })),
  ];
}

/** Shared rules apply even to runs where personal memory is unavailable. */
export async function loadRunMemoryContext(
  memory: MemoryStore,
  botId: string,
  context: AdapterContext,
  includeMemory = true,
) {
  const documents = includeMemory
    ? await readAgentMemory(memory, botId, context)
    : (await memory.read({ scope: "user", path: SPACE_RULES_PATH }, context)).documents
        .filter((document) => document.path === SPACE_RULES_PATH)
        .map((document) => ({ ...document, scope: "user" as const }));
  return buildAgentMemoryPrompt(documents);
}
