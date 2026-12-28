import { useLingui } from "@lingui/react/macro";
import type { SecondfireAppearance } from "@secondfire/secondfire-brand/appearance";
import {
  DEFAULT_SECONDFIRE_APPEARANCE,
  SECONDFIRE_EARS,
  SECONDFIRE_FURS,
  SECONDFIRE_NOSES,
  SecondfirePreferenceChange,
} from "@secondfire/secondfire-brand/appearance";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { useContext, useState } from "react";
import { SecondfireAvatar } from "../bots/secondfire-avatar";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
import type { Agent } from "./api";
import { PilotPicker, PilotStatus, usePilotAction } from "./controls";

const choices = (values: readonly string[]) =>
  values.map((id) => ({
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
  }));

export function SecondfireAppearanceScreen({ agents }: { agents: Agent[] }) {
  const { t } = useLingui();
  const context = useContext(SecondfirePreferencesContext);
  const [selection, select] = useState("");
  const action = usePilotAction();
  if (!context?.data) return <PilotStatus pending={!context?.error} error={context?.error} />;
  const agent =
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
      ? undefined
      : (agents.find(({ id }) => id === selection) ?? agents[0]);
  return (
    <>
      <SettingsGroup>
        <PilotPicker
          label={t`Tema`}
          items={[
            { id: "system", name: t`Sistema` },
            { id: "light", name: t`Chiaro` },
            { id: "dark", name: t`Scuro` },
          ]}
          value={context.data.theme}
          onChange={(theme) =>
            void action.run(() => context.save(SecondfirePreferenceChange.parse({ theme })))
          }
        />
        {agent && (
          <PilotPicker label={t`Agente`} items={agents} value={agent.id} onChange={select} />
        )}
      </SettingsGroup>
      {agent && (
        <AgentAppearance
          key={agent.id}
          agent={agent}
          saved={context.data.agents[agent.id] ?? DEFAULT_SECONDFIRE_APPEARANCE}
          save={(appearance) => context.save({ agentId: agent.id, appearance })}
        />
      )}
    </>
  );
}

function AgentAppearance({
  agent,
  saved,
  save,
}: {
  agent: Agent;
  saved: SecondfireAppearance;
  save: (appearance: SecondfireAppearance) => Promise<void>;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<SecondfireAppearance>();
  const action = usePilotAction();
  const appearance = draft ?? saved;
  return (
    <>
      <SecondfireAvatar size={96} color={agent.color} preview={appearance} />
      <SettingsGroup>
        <PilotPicker
          label={t`Orecchie`}
          items={choices(SECONDFIRE_EARS)}
          value={appearance.ears}
          onChange={(ears) =>
            setDraft({ ...appearance, ears: ears as SecondfireAppearance["ears"] })
          }
        />
        <PilotPicker
          label={t`Naso`}
          items={choices(SECONDFIRE_NOSES)}
          value={appearance.nose}
          onChange={(nose) =>
            setDraft({ ...appearance, nose: nose as SecondfireAppearance["nose"] })
          }
        />
        <PilotPicker
          label={t`Pelo`}
          items={choices(SECONDFIRE_FURS)}
          value={appearance.fur}
          onChange={(fur) => setDraft({ ...appearance, fur: fur as SecondfireAppearance["fur"] })}
        />
        <SettingsRow
          title={t`Salva aspetto`}
          disabled={action.pending || !draft}
          onPress={() =>
            void action.run(async () => {
              await save(appearance);
              setDraft(undefined);
            })
          }
        />
      </SettingsGroup>
    </>
  );
}
