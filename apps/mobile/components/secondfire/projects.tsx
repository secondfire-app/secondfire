import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@secondfire/chat-ui/native";
import { useState } from "react";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
  SettingsSwitch,
} from "../settings/settings-group";
import type { PilotProps } from "./access";
import type { Named } from "./api";
import { pilotRequest, usePilotRead } from "./api";
import {
  PilotDisclosure,
  PilotPicker,
  PilotStatus,
  PilotTextAction,
  usePilotAction,
} from "./controls";

export type Project = Named & { client: string | null; canCreatePracticeChat: boolean };
export type Team = Named & { leaderId: string; agents: (Named & { role: string | null })[] };

export function SecondfireProjects({ space, workspace, refresh }: PilotProps) {
  const { t } = useLingui();
  const read = usePilotRead<{ projects: Project[] }>(space, "projects");
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const action = usePilotAction();
  if (!read.data) return <PilotStatus pending={read.isPending} error={read.error} />;
  return (
    <>
      {read.data.projects.map(({ id, name, client }) => (
        <PilotDisclosure key={id} title={name}>
          {!!client && (
            <SettingsGroup>
              <SettingsRow title={t`Cliente`} value={client} />
            </SettingsGroup>
          )}
          <SecondfireSources
            space={space}
            scope={{ projectId: id }}
            refresh={refresh}
            editable={workspace.access.member}
          />
        </PilotDisclosure>
      ))}
      {!read.data.projects.length && (
        <SettingsGroup>
          <SettingsRow title={t`Nessun progetto nello spazio.`} />
        </SettingsGroup>
      )}
      {workspace.access.member && (
        <PilotDisclosure title={t`Nuovo progetto`}>
          <SettingsGroup>
            <SettingsInputRow
              accessibilityLabel={t`Nome del progetto`}
              placeholder={t`Nome del progetto`}
              maxLength={160}
              value={name}
              onChangeText={setName}
            />
            <SettingsInputRow
              accessibilityLabel={t`Cliente (facoltativo)`}
              placeholder={t`Cliente (facoltativo)`}
              maxLength={160}
              value={client}
              onChangeText={setClient}
            />
            <SettingsRow
              title={t`Crea progetto`}
              disabled={action.pending || !name.trim()}
              onPress={() =>
                void action.run(async () => {
                  await pilotRequest(space, "projects", "POST", {
                    name: name.trim(),
                    client: client.trim() || undefined,
                  });
                  setName("");
                  setClient("");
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

export function SecondfireTeams({ space, workspace, refresh }: PilotProps) {
  const { t } = useLingui();
  const teams = usePilotRead<{ teams: Team[] }>(space, "teams");
  const [name, setName] = useState("");
  const [leader, setLeader] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [roleAgent, setRoleAgent] = useState("");
  const action = usePilotAction();
  if (!teams.data) return <PilotStatus pending={teams.isPending} error={teams.error} />;
  const additional = members.filter((id) => id !== leader);
  return (
    <>
      {teams.data.teams.map((team) => (
        <PilotDisclosure key={team.id} title={team.name}>
          <SettingsGroup>
            {team.agents.map((agent) => (
              <SettingsRow
                key={agent.id}
                title={agent.name}
                detail={agent.role ?? undefined}
                value={agent.id === team.leaderId ? t`Coordinatore` : undefined}
              />
            ))}
          </SettingsGroup>
        </PilotDisclosure>
      ))}
      {!teams.data.teams.length && (
        <SettingsGroup>
          <SettingsRow title={t`Nessuna squadra nello spazio.`} />
        </SettingsGroup>
      )}
      {workspace.access.manage && (
        <>
          {workspace.agents.length >= 2 && (
            <PilotDisclosure title={t`Nuova squadra`}>
              <SettingsGroup>
                <SettingsInputRow
                  accessibilityLabel={t`Nome della squadra`}
                  placeholder={t`Nome della squadra`}
                  maxLength={160}
                  value={name}
                  onChangeText={setName}
                />
                <PilotPicker
                  label={t`Coordinatore`}
                  items={workspace.agents}
                  value={leader}
                  onChange={setLeader}
                />
              </SettingsGroup>
              <SettingsGroup label={t`Agenti della squadra`}>
                {workspace.agents
                  .filter(({ id }) => id !== leader)
                  .map(({ id, name }) => (
                    <SettingsSwitch
                      key={id}
                      label={name}
                      value={members.includes(id)}
                      disabled={!members.includes(id) && additional.length >= 9}
                      onChange={(on) =>
                        setMembers((previous) =>
                          on ? [...previous, id] : previous.filter((value) => value !== id),
                        )
                      }
                    />
                  ))}
                <SettingsRow
                  title={t`Crea squadra`}
                  disabled={action.pending || !leader || !additional.length || !name.trim()}
                  onPress={() =>
                    void action.run(async () => {
                      await pilotRequest(space, "teams", "POST", {
                        name: name.trim(),
                        leaderId: leader,
                        agents: [leader, ...additional],
                      });
                      setName("");
                      setMembers([]);
                      await refresh();
                    })
                  }
                />
              </SettingsGroup>
            </PilotDisclosure>
          )}
          {workspace.agents.length > 0 && (
            <PilotDisclosure title={t`Assegna un ruolo`}>
              <SettingsGroup>
                <PilotPicker
                  label={t`Agente`}
                  items={workspace.agents}
                  value={roleAgent}
                  onChange={setRoleAgent}
                />
              </SettingsGroup>
              {roleAgent && (
                <PilotTextAction
                  key={roleAgent}
                  field={t`Ruolo`}
                  label={t`Salva ruolo`}
                  maxLength={160}
                  action={async (role) => {
                    await pilotRequest(
                      space,
                      `agents/${encodeURIComponent(roleAgent)}/role`,
                      "PUT",
                      { role },
                    );
                    await refresh();
                  }}
                />
              )}
            </PilotDisclosure>
          )}
        </>
      )}
    </>
  );
}

export function SecondfireSources({
  space,
  scope,
  editable,
  practice,
  refresh,
}: {
  space: string | null;
  scope: { projectId: string } | { chatId: string };
  editable: boolean;
  practice?: boolean;
  refresh: () => Promise<void>;
}) {
  const { t } = useLingui();
  const sources = usePilotRead<{ sources: (Named & { versionId: string; version: number })[] }>(
    space,
    `sources?${new URLSearchParams(scope)}`,
  );
  const [selected, select] = useState("");
  const [name, setName] = useState("");
  const [level, setLevel] = useState("privato");
  const version = usePilotRead<{ body: string }>(
    space,
    `source-versions/${selected}`,
    Boolean(selected),
  );
  if (!sources.data) return <PilotStatus pending={sources.isPending} error={sources.error} />;
  const items = sources.data.sources.map((source) => ({
    id: source.versionId,
    name: t`${source.name} · Versione ${source.version}`,
  }));
  const levels = [
    { id: "pubblico", name: t`Pubblico` },
    { id: "privato", name: t`Privato` },
    ...(practice ? [] : [{ id: "riservato", name: t`Riservato` }]),
  ];
  return (
    <PilotDisclosure title={t`Fonti`}>
      <SettingsGroup>
        {items.length > 0 ? (
          <PilotPicker label={t`Fonte`} items={items} value={selected} onChange={select} />
        ) : (
          <SettingsRow title={t`Nessuna fonte condivisa.`} />
        )}
      </SettingsGroup>
      {selected && <PilotStatus pending={version.isPending} error={version.error} />}
      {version.data && <ChatMarkdown>{version.data.body}</ChatMarkdown>}
      {editable && (
        <PilotDisclosure title={t`Aggiungi fonte`}>
          <SettingsGroup>
            <SettingsInputRow
              accessibilityLabel={t`Nome della fonte`}
              placeholder={t`Nome della fonte`}
              maxLength={160}
              value={name}
              onChangeText={setName}
            />
            <PilotPicker label={t`Livello`} items={levels} value={level} onChange={setLevel} />
          </SettingsGroup>
          {name.trim() && (
            <PilotTextAction
              label={t`Salva fonte`}
              field={t`Testo della fonte`}
              maxLength={8000}
              multiline
              action={async (body) => {
                await pilotRequest(space, "sources", "POST", {
                  ...scope,
                  body,
                  name: name.trim(),
                  level,
                });
                setName("");
                await refresh();
              }}
            />
          )}
        </PilotDisclosure>
      )}
    </PilotDisclosure>
  );
}
