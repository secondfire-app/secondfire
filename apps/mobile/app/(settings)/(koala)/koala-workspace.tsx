import { useLingui } from "@lingui/react/macro";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { SecondfireLevels, SecondfireModels } from "../../../components/secondfire/access";
import type { Workspace } from "../../../components/secondfire/api";
import { usePilotRead, usePilotRefresh, usePilotSpace } from "../../../components/secondfire/api";
import { SecondfireAppearanceScreen } from "../../../components/secondfire/appearance";
import { PilotStatus } from "../../../components/secondfire/controls";
import { SecondfireConnectedMemory } from "../../../components/secondfire/organization-memory"; // SECONDFIRE: memory
import { PracticeInviteInput, SecondfirePractices } from "../../../components/secondfire/practices";
import { SecondfireProjects, SecondfireTeams } from "../../../components/secondfire/projects";
import { native } from "../../../lib/native/native";

export default function SecondfireWorkspace() {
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
          <SecondfireAppearanceScreen agents={props.workspace.agents} />
        )}
        {props && page === "koala-models" && <SecondfireModels {...props} />}
        {props && page === "koala-permissions" && <SecondfireLevels {...props} />}
        {props && page === "koala-projects" && <SecondfireProjects {...props} />}
        {props && page === "koala-teams" && <SecondfireTeams {...props} />}
        {props && page === "koala-chats" && (
          <SecondfirePractices
            key={`${space}:${invite?.chat ?? ""}`}
            initial={invite?.chat}
            {...props}
          />
        )}
        {props && page === "koala-memoria" && <SecondfireConnectedMemory space={space} />}
      </ScrollView>
    </>
  );
}
