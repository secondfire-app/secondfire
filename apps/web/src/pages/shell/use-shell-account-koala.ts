import type { Me } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { chatPreferencesQuery, useChatPreferences } from "../../lib/preferences/chat-preferences";
import type { SpaceQueries } from "../../lib/query/query";

export function useShellAccount(
  queries: SpaceQueries,
  userId: string | null | undefined,
  bootstrapMe: Me | null | undefined,
) {
  const { data: me } = useQuery({
    ...chatPreferencesQuery(queries, userId),
    placeholderData: bootstrapMe && bootstrapMe.userId === userId ? bootstrapMe : undefined,
  });
  const chatPreferences = useChatPreferences(me?.chatPreferences);
  return {
    me,
    chatPreferences,
    canCreateSkills: me?.canCreateSkills ?? !import.meta.env.KOALA_PILOT,
  };
}
