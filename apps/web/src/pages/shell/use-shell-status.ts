import type { AgentSkillCatalogEntry, VoiceStatus } from "@secondfire/contracts";
import type { BotChatConnection } from "@secondfire/core/messaging-providers";
import { chatConnections as chatConnectionsFrom } from "@secondfire/core/messaging-providers";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";

const NO_AGENT_SKILLS: AgentSkillCatalogEntry[] = [];
const NO_PROVIDERS: string[] = [];

/** What the space has set up that the shell offers around the chat: skills, messaging and voice. */
export function useShellStatus(
  queries: SpaceQueries,
  signedIn: boolean,
  webAliasRestricted = false, // SECONDFIRE: web-alias-access
) {
  const agentSkills =
    useQuery({
      ...queries.agentSkills.list.queryOptions(),
      enabled: !webAliasRestricted, // SECONDFIRE: web-alias-access
    }).data ?? NO_AGENT_SKILLS;
  const refreshAgentSkills = useCallback(() => {
    if (webAliasRestricted) return; // SECONDFIRE: web-alias-access
    void queryClient.invalidateQueries({ queryKey: queries.agentSkills.list.queryKey() });
  }, [queries, webAliasRestricted]);
  const messagingStatus = useQuery({
    ...queries.messaging.status.queryOptions(),
    enabled: signedIn && !webAliasRestricted, // SECONDFIRE: web-alias-access
  }).data;
  // Workspaces answer as one of the person's bots too, so their messages can start its routines.
  const installations = useQuery({
    ...queries.messaging.installations.list.queryOptions(),
    enabled: signedIn && !webAliasRestricted && Boolean(messagingStatus?.enabled), // SECONDFIRE: web-alias-access
  }).data?.installations;
  const chatConnections = useMemo<BotChatConnection[]>(
    () => chatConnectionsFrom(messagingStatus, installations),
    [messagingStatus, installations],
  );
  const voice = useQuery({
    ...queries.voice.status.queryOptions(),
    enabled: !webAliasRestricted, // SECONDFIRE: web-alias-access
  });
  /** Undefined while it loads, null when it could not. */
  const voiceStatus: (VoiceStatus & { liveChatRequired?: true }) | null | undefined = // SECONDFIRE: local-voice
    voice.data ?? (voice.isPending && !webAliasRestricted ? undefined : null); // SECONDFIRE: web-alias-access
  return {
    agentSkills,
    refreshAgentSkills,
    messagingEnabled: messagingStatus?.enabled ?? false,
    messagingProviders: messagingStatus?.providers ?? NO_PROVIDERS,
    messagingIdentities: messagingStatus?.identities,
    chatConnections,
    voiceStatus,
  };
}
