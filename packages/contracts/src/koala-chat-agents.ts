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

const Name = z.string().trim().min(1).max(200);
const oneOf = (input: { agent?: string; team?: string }) =>
  Boolean(input.agent) !== Boolean(input.team);
// Koala fork, team (21/11/2026): a whole team joins too; its leader gets the request.
export const KoalaChatAgentAddInputSchema = z
  .object({
    agent: Name.optional(),
    team: Name.optional(),
    request: z.string().trim().min(1).max(REQUEST_MAX_LENGTH),
  })
  .refine(oneOf, { message: "Pass agent or team" });
export const KoalaChatAgentRemoveInputSchema = z
  .object({ agent: Name.optional(), team: Name.optional() })
  .refine(oneOf, { message: "Pass agent or team" });

export const KOALA_TEAM_CREATE_TOOL = "create_team";
export const KOALA_TEAM_UPDATE_TOOL = "update_team";
export const KoalaTeamCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  agents: z.array(Name).min(1).max(10),
  leader: Name,
});
export const KoalaTeamUpdateInputSchema = z.object({
  team: Name,
  name: z.string().trim().min(1).max(80).optional(),
  add: z.array(Name).max(10).optional(),
  remove: z.array(Name).max(10).optional(),
  leader: Name.optional(),
});
