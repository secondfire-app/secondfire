import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { FALLBACK_BOT_COLOR } from "./chat/chat-shared";

/** What the sidebar knows of an agent's face. */
export interface KoalaTeamFaceBot {
  id: string;
  name: string;
  color: string;
  avatarSet?: BotAvatarSet;
  koalaAppearance?: KoalaAppearance;
}

interface KoalaTeamShape {
  leaderBotId: string;
  members: ReadonlyArray<{ id: string; name: string }>;
}

/** GroupAvatar shows every koala up to three; past three it shows two and a count. */
const GROUP_AVATAR_ALL_SHOWN = 3;

/**
 * Koala fork, team (21/11/2026): a team's sidebar face is its members' koalas overlapped, like a
 * group's, with the leader's koala in front. GroupAvatar stacks later members over earlier ones,
 * so the leader goes last; past three it shows only the first two (the second in front, beside the
 * count), so the leader goes second.
 */
export function koalaTeamFaces(
  team: KoalaTeamShape,
  bots: readonly KoalaTeamFaceBot[],
): GroupAvatarMember[] {
  const face = (member: { id: string; name: string }): GroupAvatarMember => {
    const bot = bots.find((candidate) => candidate.id === member.id);
    return {
      botId: member.id,
      name: bot?.name ?? member.name,
      color: bot?.color ?? FALLBACK_BOT_COLOR,
      avatarSet: bot?.avatarSet,
      koalaAppearance: bot?.koalaAppearance,
    };
  };
  const leader = team.members.filter((member) => member.id === team.leaderBotId).map(face);
  const others = team.members.filter((member) => member.id !== team.leaderBotId).map(face);
  if (team.members.length <= GROUP_AVATAR_ALL_SHOWN) return [...others, ...leader];
  return [...others.slice(0, 1), ...leader, ...others.slice(1)];
}
