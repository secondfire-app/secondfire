import * as z from "zod";

/** As a message to another agent (BOT_MESSAGE_MAX_LENGTH in @rakazo/core). */
const REQUEST_MAX_LENGTH = 8_000;

/**
 * Koala fork, agenti nella chat (21/11/2026), decision of the owner: when the person of the turn
 * asks to involve another agent («fagliela fare a Legale»), that agent joins this chat and gets
 * the request here, instead of the chat being forwarded to a conversation others see.
 */
export const KOALA_CHAT_AGENT_ADD_TOOL = "add_chat_agent";
export const KOALA_CHAT_AGENT_REMOVE_TOOL = "remove_chat_agent";

export const KoalaChatAgentAddInputSchema = z.object({
  agent: z.string().trim().min(1).max(200),
  request: z.string().trim().min(1).max(REQUEST_MAX_LENGTH),
});
export const KoalaChatAgentRemoveInputSchema = z.object({
  agent: z.string().trim().min(1).max(200),
});
