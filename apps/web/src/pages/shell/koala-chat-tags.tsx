/**
 * Koala fork, nome e ruolo (21/11/2026), drafts 2 and 3: under the chat's capsule, the agent's
 * role and its team («Designer», «Sito web»); in a team's chat, «4 agenti». Nothing for an agent
 * without a role or a team, nor in a group.
 */
import { plural } from "@lingui/core/macro";
import type { Bot } from "@rakazo/contracts";
import { KoalaRoleTag, KoalaTeamTag, useKoalaAgentTeam } from "./koala-agent-role";
import { useKoalaChatsContext } from "./koala-chats-data";

export function KoalaChatTags({
  inGroup,
  bot,
  teamMembers,
}: {
  inGroup: boolean;
  bot: Pick<Bot, "id" | "koalaRole"> | undefined;
  /** In a team's chat: how many agents the team has. */
  teamMembers?: number;
}) {
  const team = useKoalaAgentTeam(inGroup ? undefined : bot?.id);
  const state = useKoalaChatsContext();
  if (inGroup || !bot) return null;
  // Officina (23/11/2026): a table says «Mario e Johnny» in this place (KoalaChatNameMenu).
  if (state?.chat?.table && !state.removed) return null;
  if (teamMembers)
    return (
      <div data-koala-chat-tags="">
        <KoalaTeamTag label={plural(teamMembers, { one: "# agent", other: "# agents" })} />
      </div>
    );
  const role = bot.koalaRole?.trim();
  if (!role && !team) return null;
  return (
    <div data-koala-chat-tags="">
      <KoalaRoleTag role={role} />
      {team ? <KoalaTeamTag label={team.name} /> : null}
    </div>
  );
}
