import { useLingui } from "@lingui/react/macro";
import type { ComposerMention } from "@rakazo/core";
import { withPersonMentionOptions } from "@rakazo/core";
import { useMemo } from "react";
import { useComposerMentions } from "./composer/use-composer-mentions";
import { koalaJohnnyFirst } from "./koala-johnny-mention";
import { useComposerPeople } from "./koala-person-calls";

export function usePersonComposerMentions(
  props: Parameters<typeof useComposerMentions>[0] & {
    userId?: string;
    spaceId?: string | null;
    /** Koala fork, collaudo 21/11/2026: the installation turned Johnny on; he leads the people. */
    johnnyFirst?: boolean;
  },
) {
  const { t } = useLingui();
  const original = useComposerMentions(props);
  const { people, loadPeople } = useComposerPeople(props.rpc, props.spaceId, props.userId);
  const composerMentionTargets = useMemo(
    () =>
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
    [original.composerMentionTargets, people, props.userId, props.johnnyFirst, t],
  );
  return { ...original, composerMentionTargets, onMentionOpen: loadPeople };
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
