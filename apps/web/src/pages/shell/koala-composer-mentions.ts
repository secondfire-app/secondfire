import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { withPersonMentionOptions } from "@rakazo/core";
import { useMemo } from "react";
import { useComposerMentions } from "./composer/use-composer-mentions";
import type { KoalaChatsState } from "./koala-chats-data";
import { useKoalaChatsContext } from "./koala-chats-data";
import { koalaJohnnyFirst } from "./koala-johnny-mention";
import { useComposerPeople } from "./koala-person-calls";
import type { KoalaTeamFaceBot } from "./koala-team-faces";
import { koalaTeamFaces } from "./koala-team-faces";
import { useKoalaTeams } from "./koala-teams";

export function usePersonComposerMentions(
  props: Parameters<typeof useComposerMentions>[0] & {
    userId?: string;
    spaceId?: string | null;
    /** Koala fork, collaudo 21/11/2026: the installation turned Johnny on; he leads the people. */
    johnnyFirst?: boolean;
    /** The shell's chats, which it provides to its children but cannot read from the context. */
    koalaChats?: KoalaChatsState | null;
  },
) {
  const { t } = useLingui();
  const original = useComposerMentions(props);
  const { people, loadPeople } = useComposerPeople(props.rpc, props.spaceId, props.userId);
  // Koala fork, nome e ruolo (draft 3): in a team's chat the menu lists the team's agents with
  // their roles, then «Tutto il team».
  const team = useKoalaMentionTeam(props.koalaChats);
  const composerMentionTargets = useMemo(
    () =>
      koalaTeamMentions(
        koalaAgentRoles(
          personMentionSubtitles(
            koalaJohnnyFirst(
              withPersonMentionOptions(original.composerMentionTargets, people, props.userId),
              props.johnnyFirst === true,
            ),
            t({ id: "koala.person", message: "Person" }),
            {
              bot: t`Agent`,
              group: t`Group`,
              everyone: t`Everyone in this group`,
              connected: t`Connected`,
              needsAuth: t`Needs sign-in`,
            },
          ),
          props.bots,
        ),
        team && {
          memberIds: team.memberIds,
          everyone: koalaTeamEveryone(team, props.bots, {
            name: t`Everyone on the team`,
            subtitle: plural(team.memberIds.length, { one: "# agent", other: "# agents" }),
          }),
        },
      ),
    [original.composerMentionTargets, people, props.userId, props.johnnyFirst, props.bots, team, t],
  );
  return { ...original, composerMentionTargets, onMentionOpen: loadPeople };
}

/** The team of the open chat, when it is a team's chat. */
function useKoalaMentionTeam(given?: KoalaChatsState | null) {
  const context = useKoalaChatsContext();
  const chats = given ?? context;
  const teams = useKoalaTeams(chats);
  const id = chats?.removed ? undefined : chats?.chat?.team?.id;
  const team = id ? teams.data?.teams.find((entry) => entry.id === id) : undefined;
  const memberIds = team?.members.map((member) => member.id).join("\n");
  const memberNames = team?.members.map((member) => member.name).join("\n");
  return useMemo(() => {
    if (!team || !memberIds) return null;
    const ids = memberIds.split("\n");
    const names = (memberNames ?? "").split("\n");
    return {
      name: team.name,
      memberIds: ids,
      leaderBotId: team.leaderBotId,
      members: ids.map((id, index) => ({ id, name: names[index] ?? "" })),
    };
  }, [team?.name, team?.leaderBotId, memberIds, memberNames]);
}

/**
 * Integrazione del 21/11/2026 (bozza del menu @): «Tutto il team» carries the team's koalas, the
 * leader in front, so the menu draws them overlapped as the sidebar does.
 */
export function koalaTeamEveryone(
  team: { leaderBotId: string; members: ReadonlyArray<{ id: string; name: string }> },
  bots: readonly KoalaTeamFaceBot[],
  words: { name: string; subtitle: string },
): ComposerMention {
  return {
    kind: "everyone",
    id: "everyone",
    name: words.name,
    subtitle: words.subtitle,
    aliases: ["everyone"],
    faces: koalaTeamFaces(team, bots),
  };
}

/** Koala fork, nome e ruolo: an agent's line under its name is its role, when it has one. */
export function koalaAgentRoles(
  options: readonly ComposerMention[],
  bots: readonly Pick<Bot, "id" | "koalaRole">[],
): ComposerMention[] {
  return options.map((option) => {
    if (option.kind !== "bot") return option;
    // Without a role the line stays empty, as before (the kind's word was never shown).
    const role = bots.find((bot) => bot.id === option.id)?.koalaRole?.trim();
    return { ...option, subtitle: role || undefined };
  });
}

/**
 * Koala fork, nome e ruolo (draft 3): in a team's chat the team's agents lead, in the team's
 * order, then «Tutto il team»; agents outside the team are left out, people stay after.
 */
export function koalaTeamMentions(
  options: readonly ComposerMention[],
  team: { memberIds: readonly string[]; everyone: ComposerMention } | null,
): ComposerMention[] {
  if (!team) return [...options];
  const members = team.memberIds.flatMap((id) =>
    options.filter((option) => option.kind === "bot" && option.id === id),
  );
  const rest = options.filter((option) => option.kind !== "bot" && option.kind !== "everyone");
  const query = options.length ? [team.everyone] : [];
  return [...members, ...(members.length ? query : []), ...rest];
}

/** The words under a name in the `@` list that the original builds in English, in the reader's language. */
export type MentionKindLabels = {
  bot: string;
  group: string;
  everyone: string;
  connected: string;
  needsAuth: string;
};

function kindSubtitle(option: ComposerMention, labels: MentionKindLabels): string | undefined {
  if (option.kind === "bot") return labels.bot;
  if (option.kind === "group") return labels.group;
  if (option.kind === "everyone") return labels.everyone;
  if (option.kind === "connector")
    return option.authStatus === "connected" ? labels.connected : labels.needsAuth;
  // A routine's schedule is already written in the reader's language.
  return option.subtitle;
}

/** A role label distinguishes people from agents; email disambiguates only two people. */
export function personMentionSubtitles(
  options: readonly ComposerMention[],
  personLabel: string,
  labels?: MentionKindLabels,
): ComposerMention[] {
  const names = new Map<string, number>();
  for (const option of options)
    if (option.kind === "user") {
      const name = option.name.toLocaleLowerCase();
      names.set(name, (names.get(name) ?? 0) + 1);
    }
  return options.map((option) =>
    option.kind === "user"
      ? {
          ...option,
          subtitle:
            (names.get(option.name.toLocaleLowerCase()) ?? 0) > 1
              ? option.subtitle || personLabel
              : personLabel,
        }
      : labels
        ? { ...option, subtitle: kindSubtitle(option, labels) }
        : option,
  );
}
