import { useLingui } from "@lingui/react/macro";
import type { OrganizationModelConnectInput } from "@rakazo/contracts";
import {
  OPENAI_COMPATIBLE_PROVIDER_ID,
  OrganizationModelConnectInputSchema,
  organizationModelProviders,
} from "@rakazo/contracts";
import { useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useThemedStyles } from "../../lib/native/native";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { NativeActionButton } from "../native/native-action-button";
import { MenuPicker } from "../ui/menu-picker";
import { DisclosureRow } from "./model-connection-fields";
import { createModelsStyles } from "./model-connection-styles";

type Draft = { label: string; modelId: string; apiKey: string; baseUrl: string };
const emptyDraft: Draft = { label: "", modelId: "", apiKey: "", baseUrl: "" };

type Change =
  | { kind: "select"; id: string | null; modelId?: string }
  | { kind: "practice"; id: string | null }
  | { kind: "remove"; id: string }
  | { kind: "create"; input: OrganizationModelConnectInput };

export function OrganizationModelSettings({
  providers,
  spaceId,
}: {
  providers: ReadonlyArray<{ id: string; name: string; baseUrl?: string }>;
  spaceId: string;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createModelsStyles);
  const read = rpcQuery("models/organizationConnections/available", undefined, spaceId);
  const { data: view } = useScreenQuery(read);
  const [adding, setAdding] = useState(false);
  const [provider, setProvider] = useState("");
  const [draft, setDraft] = useState(emptyDraft);
  const save = useSave({
    target: { scope: "space", spaceId },
    save: async (change: Change, send) => {
      if (change.kind === "select")
        await send("models/organizationConnections/select", {
          id: change.id,
          modelId: change.modelId,
        });
      else if (change.kind === "practice")
        await send("models/organizationConnections/selectForPractices", { id: change.id });
      else if (change.kind === "remove")
        await send("models/organizationConnections/remove", { id: change.id });
      else await send("models/organizationConnections/create", change.input);
    },
    stale: [read.queryKey, rpcQuery("me", undefined, spaceId).queryKey],
    onSaved: (_, change) => {
      if (change.kind === "create") {
        setDraft(emptyDraft);
        setAdding(false);
      }
    },
  });
  if (
    !view ||
    (!view.connections.length && !view.selectedId && !view.canManage && !view.canSelectPractice)
  )
    return null;
  const modelOptions = (view.modelOptions ?? view.connections).map((entry) => ({
    ...entry,
    key: JSON.stringify([entry.id, entry.modelId]),
  }));
  const selected = modelOptions.find(
    (entry) =>
      entry.id === view.selectedId &&
      (!view.selectedModelId || entry.modelId === view.selectedModelId),
  );
  const compatible = provider === OPENAI_COMPATIBLE_PROVIDER_ID;
  const input = {
    ...draft,
    provider,
    baseUrl: compatible ? draft.baseUrl : undefined,
  };
  const fields = [
    ...(compatible ? [{ key: "baseUrl" as const, label: t`Base URL` }] : []),
    { key: "modelId" as const, label: t`Model ID` },
    { key: "label" as const, label: t`Connection name` },
    { key: "apiKey" as const, label: t`API key` },
  ];
  return (
    <>
      {view.connections.length || view.selectedId ? (
        <View style={styles.card}>
          <MenuPicker
            label="Modello aziendale per questo spazio"
            value={
              selected?.key ??
              (view.selectedId
                ? JSON.stringify([view.selectedId, view.selectedModelId ?? null])
                : "")
            }
            placeholder={t`Unavailable organization model`}
            choices={[
              { key: "", label: "Nessun modello aziendale selezionato" },
              ...modelOptions.map((entry) => ({ key: entry.key, label: entry.label })),
            ]}
            disabled={save.pending}
            onChange={(key) => {
              const option = modelOptions.find((entry) => entry.key === key);
              save.run({ kind: "select", id: option?.id ?? null, modelId: option?.modelId });
            }}
          />
        </View>
      ) : null}
      {view.canManage || view.canSelectPractice ? (
        <>
          <MenuPicker
            label="Modello aziendale per le pratiche"
            placeholder="Nessun modello"
            value={view.practiceModelId ?? ""}
            choices={[
              { key: "", label: "Nessun modello" },
              ...(view.practiceOptions ?? view.connections).map((item) => ({
                key: item.id,
                label: item.label,
              })),
            ]}
            disabled={save.pending}
            onChange={(id) => save.run({ kind: "practice", id: id || null })}
          />
          {view.practiceModelNotice ? (
            <Text accessibilityRole="alert">
              Una domanda del commercialista si è fermata senza addebiti. Scegli un modello
              aziendale disponibile per le pratiche.
            </Text>
          ) : null}
        </>
      ) : null}
      {view.canManage ? (
        <>
          <DisclosureRow
            label={t`Add organization model`}
            expanded={adding}
            onPress={() => {
              if (save.pending) return;
              setDraft(emptyDraft);
              save.reset();
              setAdding(!adding);
            }}
          />
          {adding ? (
            <>
              <MenuPicker
                label={t`Provider`}
                placeholder={t`Choose a provider`}
                value={provider}
                choices={organizationModelProviders(providers).map((entry) => ({
                  key: entry.id,
                  label: entry.name,
                }))}
                disabled={save.pending}
                onChange={setProvider}
              />
              {fields.map(({ key, label }) => (
                <View key={key}>
                  <Text style={styles.sectionTitle}>{label}</Text>
                  <TextInput
                    accessibilityLabel={label}
                    style={styles.keyInput}
                    value={draft[key]}
                    secureTextEntry={key === "apiKey"}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!save.pending}
                    onChangeText={(value) => setDraft({ ...draft, [key]: value })}
                  />
                </View>
              ))}
              <NativeActionButton
                label={t`Add organization model`}
                disabled={
                  save.pending ||
                  !provider ||
                  !OrganizationModelConnectInputSchema.safeParse(input).success
                }
                onPress={() => save.run({ kind: "create", input })}
              />
            </>
          ) : view.connections.length ? (
            <MenuPicker
              label={t`Remove organization model`}
              value=""
              placeholder={t`Choose a connection`}
              choices={view.connections.map((entry) => ({ key: entry.id, label: entry.label }))}
              disabled={save.pending}
              onChange={(id) => {
                const connection = view.connections.find((entry) => entry.id === id);
                if (!connection) return;
                Alert.alert(
                  t`Remove ${connection.label} for everyone in the organization?`,
                  undefined,
                  [
                    { text: t`Cancel`, style: "cancel" },
                    {
                      text: t`Remove`,
                      style: "destructive",
                      onPress: () => save.run({ kind: "remove", id }),
                    },
                  ],
                );
              }}
            />
          ) : null}
        </>
      ) : null}
      {save.error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {errorText(save.error, t`Could not save organization model`)}
        </Text>
      ) : null}
    </>
  );
}
