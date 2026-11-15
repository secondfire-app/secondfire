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
  const original = useComposerMentions(props);
  const { people, loadPeople } = useComposerPeople(props.rpc, props.spaceId, props.userId);
  const composerMentionTargets = useMemo(
    () => withPersonMentionOptions(original.composerMentionTargets, people, props.userId),
    [original.composerMentionTargets, people, props.userId],
  );
  return { ...original, composerMentionTargets, onMentionOpen: loadPeople };
}
