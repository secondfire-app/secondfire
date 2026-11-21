import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner: a team is like an agent made of
 * agents (name, members, leader). Its chats are chats with the leader that the team's agents are in.
 */
export const KOALA_TEAM_MEMBERS_MAX = 10;
export const KoalaAgentTeamSchema = z.object({
  id: Id,
  name: z.string(),
  leaderBotId: Id,
  members: z.array(z.object({ id: Id, name: z.string() })),
  createdByName: z.string(),
  canEdit: z.boolean(),
});
export type KoalaAgentTeamView = z.infer<typeof KoalaAgentTeamSchema>;
const TeamName = z.string().trim().min(1).max(80);
const Members = z.array(Id).min(1).max(KOALA_TEAM_MEMBERS_MAX);

export const koalaTeamsContract = {
  list: oc.output(z.object({ teams: z.array(KoalaAgentTeamSchema), canCreate: z.boolean() })),
  create: oc
    .input(z.strictObject({ name: TeamName, botIds: Members, leaderBotId: Id }))
    .output(KoalaAgentTeamSchema),
  update: oc
    .input(
      z.strictObject({
        teamId: Id,
        name: TeamName.optional(),
        botIds: Members.optional(),
        leaderBotId: Id.optional(),
      }),
    )
    .output(KoalaAgentTeamSchema),
  remove: oc.input(z.strictObject({ teamId: Id })).output(z.object({ ok: z.literal(true) })),
};
