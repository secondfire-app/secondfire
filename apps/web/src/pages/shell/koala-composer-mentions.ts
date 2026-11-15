import { useLingui } from "@lingui/react/macro";
import type { ComposerMention } from "@rakazo/core";
import { withPersonMentionOptions } from "@rakazo/core";
import { useMemo } from "react";
import { useComposerPeople } from "./koala-person-calls";
import { useComposerMentions } from "./use-composer-mentions";

export function usePersonComposerMentions(
  props: Parameters<typeof useComposerMentions>[0] & {
    userId?: string;
    spaceId?: string | null;
  },
) {
  const { t } = useLingui();
  const original = useComposerMentions(props);
  const { people, loadPeople } = useComposerPeople(props.rpc, props.spaceId, props.userId);
  const composerMentionTargets = useMemo(
    () =>
      personMentionSubtitles(
        withPersonMentionOptions(original.composerMentionTargets, people, props.userId),
        t({ id: "koala.person", message: "Person" }),
      ),
    [original.composerMentionTargets, people, props.userId, t],
  );
  return { ...original, composerMentionTargets, onMentionOpen: loadPeople };
}

/** A role label distinguishes people from agents; email disambiguates only two people. */
export function personMentionSubtitles(
  options: readonly ComposerMention[],
  personLabel: string,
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
      : option,
  );
}
