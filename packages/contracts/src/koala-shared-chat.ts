import * as z from "zod";
import { GROUP_MEMBER_MAX, GROUP_NAME_MAX_LENGTH } from "./spaces/groups.js";

/**
 * Koala fork, chat condivisa (21/11/2026): the owner asked Koala Manager for a chat shared with
 * the whole team and it created an agent instead. This tool does what a person does in the app:
 * a new chat with one agent shared with people, or a group chat of agents that the people see.
 */
export const KOALA_SHARED_CHAT_TOOL = "create_shared_chat";

/** People named in one request; a space with more uses everyone. */
export const KOALA_SHARED_CHAT_PEOPLE_MAX = 50;

const names = (max: number) => z.array(z.string().trim().min(1).max(200)).max(max);

export const KoalaSharedChatInputSchema = z
  .object({
    title: z.string().trim().min(1).max(GROUP_NAME_MAX_LENGTH),
    people: names(KOALA_SHARED_CHAT_PEOPLE_MAX).optional(),
    everyone: z.boolean().optional(),
    agents: names(GROUP_MEMBER_MAX).optional(),
    all_agents: z.boolean().optional(),
  })
  .refine((input) => input.everyone === true || Boolean(input.people?.length), {
    message: "Name the people (people) or pass everyone: true",
  })
  .refine((input) => !(input.all_agents === true && input.agents?.length), {
    message: "Pass agents or all_agents, not both",
  });
export type KoalaSharedChatInput = z.infer<typeof KoalaSharedChatInputSchema>;
