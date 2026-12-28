import { useLingui } from "@lingui/react/macro";
import { newClientId } from "@secondfire/core";
import { useState } from "react";
import { Alert } from "react-native";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "../settings/settings-group";
import type { Named, Workspace } from "./api";
import { pilotRequest, usePilotRead } from "./api";
import {
  PilotDisclosure,
  PilotPicker,
  PilotStatus,
  PilotTextAction,
  usePilotAction,
} from "./controls";

type Grant = Named & { modelId: string; type: "person" | "agent" };
type Model = { id: string; label: string };
type Grants = {
  people: Named[];
  models: Named[];
  grants: Grant[];
};
export type PilotProps = {
  space: string | null;
  workspace: Workspace;
  refresh: () => Promise<void>;
};

export function SecondfireModels({ space, workspace, refresh }: PilotProps) {
  const { t } = useLingui();
  const manager = workspace.access.manage;
  const grants = usePilotRead<Grants>(space, "model-grants", manager);
  const models = usePilotRead<{ models: Model[] }>(space, "models", !manager);
  const [model, setModel] = useState("");
  const [person, setPerson] = useState("");
  const [bot, setBot] = useState("");
  const action = usePilotAction();
  const personalModels = workspace.personalModels && (
    <SettingsGroup>
      <SettingsSwitch
        label={t`Abbonamenti e chiavi personali`}
        value={workspace.personalModels.enabled}
        disabled={action.pending}
        onChange={(enabled) =>
          void action.run(async () => {
            await pilotRequest(space, "personal-models", "PUT", { enabled });
            await refresh();
          })
        }
      />
    </SettingsGroup>
  );
  if (!manager) {
    return models.data ? (
      <>
        {personalModels}
        <SettingsGroup>
          {models.data.models.map(({ id, label }) => (
            <SettingsRow key={id} title={label} />
          ))}
          {!models.data.models.length && <SettingsRow title={t`Nessun modello concesso.`} />}
        </SettingsGroup>
      </>
    ) : (
      <PilotStatus pending={models.isPending} error={models.error} />
    );
  }
  if (!grants.data) return <PilotStatus pending={grants.isPending} error={grants.error} />;
  return (
    <>
      {personalModels}
      {grants.data.models.map(({ id, name }) => (
        <SettingsGroup key={id} label={name}>
          {grants.data.grants
            .filter((grant) => grant.modelId === id)
            .map((grant) => (
              <SettingsRow
                key={`${grant.type}:${grant.id}`}
                title={grant.name}
                value={grant.type === "person" ? t`Persona` : t`Agente`}
                onPress={() =>
                  Alert.alert(grant.name, undefined, [
                    { text: t`Annulla`, style: "cancel" },
                    {
                      text: t`Revoca accesso`,
                      style: "destructive",
                      onPress: () =>
                        void action.run(async () => {
                          await pilotRequest(space, "model-grants", "DELETE", grant);
                          await refresh();
                        }),
                    },
                  ])
                }
                disabled={action.pending}
              />
            ))}
          {!grants.data.grants.some((grant) => grant.modelId === id) && (
            <SettingsRow title={t`Nessuna concessione`} />
          )}
        </SettingsGroup>
      ))}
      {grants.data.models.length > 0 && (
        <PilotDisclosure title={t`Nuova concessione`}>
          <SettingsGroup>
            <PilotPicker
              label={t`Modello`}
              items={grants.data.models}
              value={model}
              onChange={setModel}
            />
            <PilotPicker
              label={t`Persona`}
              items={grants.data.people}
              value={person}
              onChange={setPerson}
            />
            <PilotPicker label={t`Agente`} items={workspace.agents} value={bot} onChange={setBot} />
            <SettingsRow
              title={t`Concedi modello`}
              disabled={action.pending || !model || !person || !bot}
              onPress={() =>
                void action.run(async () => {
                  await pilotRequest(space, "model-grants", "POST", {
                    modelId: model,
                    personId: person,
                    botId: bot,
                  });
                  await refresh();
                })
              }
            />
          </SettingsGroup>
        </PilotDisclosure>
      )}
    </>
  );
}

export function SecondfireLevels({ space, workspace, refresh }: PilotProps) {
  const { t } = useLingui();
  const levels = [
    { id: "pubblico", name: t`Pubblico` },
    { id: "privato", name: t`Privato` },
    { id: "riservato", name: t`Riservato` },
  ];
  const read = usePilotRead<{
    documents: (Named & { level: string; canChangeLevel: boolean; canRequestDelivery: boolean })[];
    blocked: { level: string }[];
    deliveries: (Named & {
      destination: string;
      status: "pending" | "sending" | "sent" | "uncertain";
      canApprove: boolean;
    })[];
  }>(space, "levels-and-approvals");
  const [document, setDocument] = useState("");
  const [attempt, setAttempt] = useState<{
    artifactId: string;
    destination: string;
    requestId: string;
  }>();
  const action = usePilotAction();
  if (!read.data) return <PilotStatus pending={read.isPending} error={read.error} />;
  const { documents, blocked, deliveries } = read.data;
  const deliverable = documents.filter(({ canRequestDelivery }) => canRequestDelivery);
  const statuses = {
    pending: t`Da approvare`,
    sending: t`In invio`,
    sent: t`Inviato`,
    uncertain: t`Esito incerto`,
  };
  return (
    <>
      <SettingsGroup label={t`Livelli dei documenti`}>
        {documents.map((doc) =>
          doc.canChangeLevel ? (
            <PilotPicker
              key={doc.id}
              label={doc.name}
              items={levels}
              value={doc.level}
              onChange={(level) =>
                void action.run(async () => {
                  await pilotRequest(space, `documents/${encodeURIComponent(doc.id)}`, "PUT", {
                    level,
                  });
                  await refresh();
                })
              }
            />
          ) : (
            <SettingsRow
              key={doc.id}
              title={doc.name}
              value={levels.find(({ id }) => id === doc.level)?.name}
            />
          ),
        )}
        {!documents.length && <SettingsRow title={t`Nessun documento nello spazio.`} />}
      </SettingsGroup>
      {deliveries.length > 0 && (
        <SettingsGroup label={t`Approvazioni di invio`}>
          {deliveries.map((delivery) => (
            <SettingsRow
              key={delivery.id}
              title={delivery.name}
              detail={delivery.destination}
              value={statuses[delivery.status]}
              onPress={
                delivery.canApprove
                  ? () =>
                      Alert.alert(delivery.name, delivery.destination, [
                        { text: t`Annulla`, style: "cancel" },
                        {
                          text: t`Approva questo invio`,
                          onPress: () =>
                            void action.run(async () => {
                              await pilotRequest(
                                space,
                                `deliveries/${delivery.id}/approve`,
                                "POST",
                                { choice: "once" },
                              );
                              await refresh();
                            }),
                        },
                      ])
                  : undefined
              }
            />
          ))}
        </SettingsGroup>
      )}
      {deliverable.length > 0 && (
        <PilotDisclosure title={t`Richiedi invio`}>
          <SettingsGroup>
            <PilotPicker
              label={t`Documento`}
              items={deliverable}
              value={document}
              onChange={setDocument}
            />
          </SettingsGroup>
          {deliverable.some(({ id }) => id === document) && (
            <PilotTextAction
              label={t`Richiedi invio`}
              field={t`Indirizzo di destinazione`}
              maxLength={512}
              action={async (destination) => {
                const data =
                  attempt && attempt.artifactId === document && attempt.destination === destination
                    ? attempt
                    : { artifactId: document, destination, requestId: newClientId() };
                setAttempt(data);
                await pilotRequest(space, "deliveries", "POST", data);
                setAttempt(undefined);
                await refresh();
              }}
            />
          )}
        </PilotDisclosure>
      )}
      {workspace.access.manage && (
        <SettingsGroup label={t`Blocca l’uso nei modelli`}>
          {levels.slice(1).map(({ id, name }) => (
            <SettingsSwitch
              key={id}
              label={name}
              value={id === "riservato" || blocked.some(({ level }) => level === id)}
              disabled={action.pending || id === "riservato"}
              onChange={(value) =>
                void action.run(async () => {
                  await pilotRequest(space, `model-levels/${id}`, "PUT", { blocked: value });
                  await refresh();
                })
              }
            />
          ))}
        </SettingsGroup>
      )}
    </>
  );
}
