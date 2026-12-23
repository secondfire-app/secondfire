import { useLingui } from "@lingui/react/macro";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { KoalaLevels, KoalaModels } from "../../../components/koala/access";
import type { Workspace } from "../../../components/koala/api";
import { usePilotRead, usePilotRefresh, usePilotSpace } from "../../../components/koala/api";
import { KoalaAppearanceScreen } from "../../../components/koala/appearance";
import { PilotStatus } from "../../../components/koala/controls";
import { KoalaConnectedMemory } from "../../../components/koala/organization-memory"; // SECONDFIRE: memory
import { KoalaPractices, PracticeInviteInput } from "../../../components/koala/practices";
import { KoalaProjects, KoalaTeams } from "../../../components/koala/projects";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { native } from "../../../lib/native/native";

export default function KoalaWorkspace() {
  const { t } = useLingui();
  const { page, label } = useLocalSearchParams<{ page?: string; label?: string }>();
  const currentSpace = usePilotSpace();
  const [invite, setInvite] = useState<{ chat: string; space: string }>();
  const space = page === "koala-chats" ? (invite?.space ?? currentSpace) : currentSpace;
  const refresh = usePilotRefresh(space, space !== currentSpace);
  const workspace = usePilotRead<Workspace>(space, "workspace");
  const props = workspace.data && { space, workspace: workspace.data, refresh };
  return (
    <>
      <Stack.Screen
        options={{
          ...glassHeaderOptions(label ?? t`Rakazo`),
          contentStyle: { backgroundColor: native.groupedPage },
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 18, gap: 14 }}
        keyboardShouldPersistTaps="handled"
      >
        {page === "koala-chats" && (
          <PracticeInviteInput
            open={(target) => {
              setInvite(target);
              if (target.space === space) void refresh();
            }}
          />
        )}
        {!props && <PilotStatus pending={workspace.isPending} error={workspace.error} />}
        {props && page === "koala-aspetto" && (
          <KoalaAppearanceScreen agents={props.workspace.agents} />
        )}
        {props && page === "koala-models" && <KoalaModels {...props} />}
        {props && page === "koala-permissions" && <KoalaLevels {...props} />}
        {props && page === "koala-projects" && <KoalaProjects {...props} />}
        {props && page === "koala-teams" && <KoalaTeams {...props} />}
        {props && page === "koala-chats" && (
          <KoalaPractices
            key={`${space}:${invite?.chat ?? ""}`}
            initial={invite?.chat}
            {...props}
          />
        )}
        {props && page === "koala-memoria" && <KoalaConnectedMemory space={space} />}
      </ScrollView>
    </>
  );
}
