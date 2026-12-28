import type { Me } from "@secondfire/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { setWebAliasRestricted } from "../../lib/auth/secondfire-web-alias-ui";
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
  const webAliasRestricted = me?.webAliasRestricted === true;
  useEffect(() => {
    setWebAliasRestricted(webAliasRestricted);
    return () => setWebAliasRestricted(false);
  }, [webAliasRestricted]);
  return {
    me,
    chatPreferences,
    canCreateSkills:
      me?.canCreateSkills ?? !(import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT),
    webAliasRestricted,
  };
}
