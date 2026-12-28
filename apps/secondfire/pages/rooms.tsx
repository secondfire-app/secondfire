import { Button, Checkbox, FieldLabel } from "@secondfire/ui-web";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { PRACTICE_INVITE_PATH } from "../nav-links.js";
import { ActionForm, BodyField, optionsOf, Picker, Result, TextField } from "../page-controls.js";
import type { Named, PilotPage, Workspace } from "../page-data.js";
import { usePilotRead } from "../page-data.js";

type Project = Named & { client: string | null; canCreatePracticeChat: boolean };
type Team = Named & { leaderId: string; agents: (Named & { role: string | null })[] };
type Room = Named & {
  practice: boolean;
  projectId: string | null;
  teamId: string | null;
  canManageInvites: boolean;
};
type PageProps = { page: PilotPage; workspace: Workspace };
type Invite = { email: string; accepted: boolean };
type Source = Named & { versionId: string; version: number; level: string };
const formValue = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function Sources({
  page,
  scope,
  editable,
}: {
  page: PilotPage;
  scope: { projectId: string } | { chatId: string };
  editable: boolean;
}) {
  const sources = usePilotRead<{ sources: Source[] }>(
    page,
    `sources?${new URLSearchParams(scope)}`,
  );
  const [selected, select] = useState<string>();
  const [level, setLevel] = useState("privato");
  const source = usePilotRead<{ body: string }>(
    page,
    `source-versions/${selected ?? ""}`,
    Boolean(selected),
  );
  return (
    <section className="space-y-3">
      <h3 className="font-medium">Fonti</h3>
      <Result pending={sources.isPending} error={sources.error} />
      {sources.data?.sources.length === 0 && (
        <p className="text-sm text-muted-foreground">Nessuna fonte condivisa.</p>
      )}
      <ul className="space-y-2">
        {sources.data?.sources.map(({ versionId, name, version, level: sourceLevel }) => (
          <li key={versionId}>
            <Button
              variant="text"
              onClick={() => select(selected === versionId ? undefined : versionId)}
            >
              {name} · versione {version} · {sourceLevel}
            </Button>
            {selected === versionId && (
              <>
                <Result pending={source.isPending} error={source.error} />
                <p className="whitespace-pre-wrap break-words py-2">{source.data?.body}</p>
              </>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <details>
          <summary className="cursor-pointer">Aggiungi una fonte di testo</summary>
          <div className="mt-3">
            <ActionForm
              page={page}
              label="Aggiungi fonte"
              submit={(data, save) =>
                save({
                  path: "sources",
                  method: "POST",
                  data: {
                    ...scope,
                    name: formValue(data, "name"),
                    body: formValue(data, "body"),
                    level,
                  },
                })
              }
            >
              <TextField name="name" label="Titolo" />
              <BodyField label="Testo" />
              <Picker
                label="Livello"
                value={level}
                options={[
                  { value: "pubblico", label: "Pubblico" },
                  { value: "privato", label: "Privato" },
                  { value: "riservato", label: "Riservato" },
                ]}
                onChange={setLevel}
              />
            </ActionForm>
          </div>
        </details>
      )}
    </section>
  );
}

export function Projects({ page, workspace }: PageProps) {
  const aliasRestricted = workspace.restrictedWebAlias === true;
  const read = usePilotRead<{ projects: Project[] }>(page, "projects");
  const [selected, select] = useState<string>();
  const project = read.data?.projects.find(({ id }) => id === selected);
  if (!read.data) return <Result pending={read.isPending} error={read.error} />;
  return (
    <div className="space-y-5">
      {read.data.projects.length === 0 && (
        <p className="text-muted-foreground">Nessun progetto nello spazio.</p>
      )}
      {read.data.projects.length > 0 && (
        <Picker
          label="Progetto"
          value={selected ?? null}
          options={optionsOf(read.data.projects)}
          onChange={select}
        />
      )}
      {project && (
        <div className="space-y-3" key={project.id}>
          {project.client && <p className="text-sm text-muted-foreground">{project.client}</p>}
          <Sources
            page={page}
            scope={{ projectId: project.id }}
            editable={!aliasRestricted && workspace.access.member}
          />
        </div>
      )}
      {!aliasRestricted && workspace.access.member && (
        <details>
          <summary className="cursor-pointer font-medium">Nuovo progetto</summary>
          <div className="mt-3">
            <ActionForm
              label="Crea progetto"
              page={page}
              submit={async (data, save) => {
                const project = (await save({
                  path: "projects",
                  method: "POST",
                  data: {
                    name: formValue(data, "name"),
                    client: formValue(data, "client") || undefined,
                  },
                })) as Named;
                select(project.id);
              }}
            >
              <TextField name="name" label="Nome" />
              <TextField name="client" label="Cliente (facoltativo)" required={false} />
            </ActionForm>
          </div>
        </details>
      )}
    </div>
  );
}

export function Teams({ page, workspace }: PageProps) {
  const read = usePilotRead<{ teams: Team[] }>(page, "teams");
  const [leaderId, setLeader] = useState<string | null>(null);
  const [agents, setAgents] = useState<string[]>([]);
  const [roleId, setRole] = useState<string | null>(null);
  if (!read.data) return <Result pending={read.isPending} error={read.error} />;
  return (
    <div className="space-y-5">
      {read.data.teams.length === 0 && (
        <p className="text-muted-foreground">Nessuna squadra nello spazio.</p>
      )}
      {read.data.teams.map((team) => (
        <details className="border-b pb-3" key={team.id}>
          <summary className="cursor-pointer font-medium">{team.name}</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {team.agents.map((agent) => (
              <li key={agent.id}>
                {agent.name}
                {agent.id === team.leaderId ? " · Coordinatore" : ""}
                {agent.role ? ` · ${agent.role}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {workspace.access.manage && (
        <>
          <details>
            <summary className="cursor-pointer font-medium">Nuova squadra</summary>
            <div className="mt-3">
              <ActionForm
                label="Crea squadra"
                page={page}
                disabled={!leaderId || !agents.some((id) => id !== leaderId)}
                submit={async (data, save) => {
                  await save({
                    path: "teams",
                    method: "POST",
                    data: {
                      name: formValue(data, "name"),
                      leaderId,
                      agents: [...new Set([leaderId, ...agents])],
                    },
                  });
                  setAgents([]);
                }}
              >
                <TextField name="name" label="Nome" />
                <Picker
                  label="Coordinatore"
                  value={leaderId}
                  options={optionsOf(workspace.agents)}
                  onChange={setLeader}
                />
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Agenti della squadra</legend>
                  {workspace.agents
                    .filter(({ id }) => id !== leaderId)
                    .map(({ id, name }) => (
                      <FieldLabel key={id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={agents.includes(id)}
                          onCheckedChange={(checked) =>
                            setAgents((current) =>
                              checked ? [...current, id] : current.filter((value) => value !== id),
                            )
                          }
                        />
                        {name}
                      </FieldLabel>
                    ))}
                </fieldset>
              </ActionForm>
            </div>
          </details>
          <details>
            <summary className="cursor-pointer font-medium">Assegna un ruolo</summary>
            <div className="mt-3">
              <ActionForm
                label="Salva ruolo"
                page={page}
                disabled={!roleId}
                submit={(data, save) =>
                  save({
                    path: `agents/${encodeURIComponent(roleId ?? "")}/role`,
                    method: "PUT",
                    data: { role: formValue(data, "role") },
                  })
                }
              >
                <Picker
                  label="Agente"
                  value={roleId}
                  options={optionsOf(workspace.agents)}
                  onChange={setRole}
                />
                <TextField name="role" label="Ruolo" />
              </ActionForm>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function RoomDetail({ page, room, workspace }: PageProps & { room: Room }) {
  const aliasRestricted = workspace.restrictedWebAlias === true;
  const path = `chats/${room.id}`;
  const messages = usePilotRead<{
    messages: { id: string; author: string; body: string; replyTo: string | null }[];
  }>(page, `${path}/messages`);
  const details = usePilotRead<{
    agents: { botId: string; name: string }[];
    canAskPractice: boolean;
  }>(page, path);
  const invites = usePilotRead<{ invites: Invite[] }>(
    page,
    `${path}/invites`,
    !aliasRestricted && room.canManageInvites,
  );
  const [replyTo, setReply] = useState<string>();
  const [inviteStatus, setInviteStatus] = useState("");
  const revokeInvite = useMutation({ mutationFn: page.save });
  const [answerAttempt, setAnswerAttempt] = useState<{
    question: string;
    botId?: string;
    modelId?: string;
    requestId: string;
  }>();
  const [agent, selectAgent] = useState<string | null>(null);
  const [model, selectModel] = useState<string | null>(null);
  const selectedAgent = agent ?? details.data?.agents[0]?.botId ?? null;
  const models = usePilotRead<{ models: { id: string; label: string }[] }>(
    page,
    `models?botId=${encodeURIComponent(selectedAgent ?? "")}`,
    !aliasRestricted && Boolean(selectedAgent && (!room.practice || workspace.access.manage)),
  );
  const modelOptions = (models.data?.models ?? []).map(({ id, label }) => ({ value: id, label }));
  const canAsk = room.practice ? details.data?.canAskPractice : modelOptions.length > 0;
  const agentPicker = (
    <Picker
      label="Agente"
      value={selectedAgent}
      options={(details.data?.agents ?? []).map(({ botId, name }) => ({
        value: botId,
        label: name,
      }))}
      onChange={(id) => {
        selectAgent(id);
        selectModel(null);
      }}
    />
  );
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
        {details.data?.agents.map((entry) => (
          <span key={entry.botId}>{entry.name}</span>
        ))}
      </div>
      <Result pending={messages.isPending} error={messages.error} />
      <Result pending={false} error={details.error} />
      {messages.data?.messages.length === 0 && (
        <p className="text-muted-foreground">Nessun messaggio.</p>
      )}
      <ol className="space-y-3">
        {messages.data?.messages.map((message) => (
          <li key={message.id} className="border-b pb-2">
            <p className="font-medium">{message.author}</p>
            {message.replyTo && (
              <blockquote className="border-s pl-2 text-sm text-muted-foreground">
                {messages.data?.messages
                  .find(({ id }) => id === message.replyTo)
                  ?.body.slice(0, 100) ?? "Messaggio precedente"}
              </blockquote>
            )}
            <p className="whitespace-pre-wrap break-words">{message.body}</p>
            <Button variant="text" size="sm" onClick={() => setReply(message.id)}>
              Rispondi
            </Button>
          </li>
        ))}
      </ol>
      <ActionForm
        page={page}
        label="Invia messaggio"
        submit={async (data, save) => {
          await save({
            path: `${path}/messages`,
            method: "POST",
            data: { body: formValue(data, "body"), replyTo },
          });
          setReply(undefined);
        }}
      >
        {replyTo && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>
              Risposta a {messages.data?.messages.find(({ id }) => id === replyTo)?.author}
            </span>
            <Button type="button" variant="ghost" onClick={() => setReply(undefined)}>
              Annulla
            </Button>
          </div>
        )}
        <BodyField label="Messaggio" />
      </ActionForm>
      {!aliasRestricted && selectedAgent && canAsk && (
        <details>
          <summary className="cursor-pointer">Chiedi all’agente</summary>
          <div className="mt-3">
            <ActionForm
              page={page}
              label="Chiedi all’agente"
              disabled={!room.practice && !model}
              submit={async (data, save) => {
                const question = formValue(data, "question");
                const botId = room.practice ? undefined : selectedAgent;
                const modelId = room.practice ? undefined : (model ?? undefined);
                const attempt =
                  answerAttempt &&
                  answerAttempt.question === question &&
                  answerAttempt.botId === botId &&
                  answerAttempt.modelId === modelId
                    ? answerAttempt
                    : { question, botId, modelId, requestId: crypto.randomUUID() };
                setAnswerAttempt(attempt);
                await save({
                  path: `${path}/answers`,
                  method: "POST",
                  data: attempt,
                });
                setAnswerAttempt(undefined);
              }}
            >
              {!room.practice && (
                <>
                  {agentPicker}
                  <Result pending={models.isPending} error={models.error} />
                  <Picker
                    label="Modello"
                    value={model}
                    options={modelOptions}
                    onChange={selectModel}
                  />
                </>
              )}
              <TextField name="question" label="Domanda" maxLength={8000} />
            </ActionForm>
          </div>
        </details>
      )}
      {!aliasRestricted && room.practice && workspace.access.manage && selectedAgent && (
        <details>
          <summary className="cursor-pointer">Modello per la pratica</summary>
          <div className="mt-3">
            <ActionForm
              page={page}
              label="Salva modello"
              disabled={!model}
              submit={(_, save) =>
                save({
                  path: `${path}/model`,
                  method: "PUT",
                  data: { botId: selectedAgent, modelId: model },
                })
              }
            >
              {agentPicker}
              <Result pending={models.isPending} error={models.error} />
              <Picker
                label="Modello aziendale"
                value={model}
                options={modelOptions}
                onChange={selectModel}
              />
            </ActionForm>
          </div>
        </details>
      )}
      {!aliasRestricted && room.canManageInvites && (
        <details>
          <summary className="cursor-pointer">Inviti alla pratica</summary>
          <div className="mt-3 space-y-3">
            <Result pending={invites.isPending} error={invites.error} />
            {invites.data?.invites.some(({ accepted }) => !accepted) && (
              <>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    const url = new URL(PRACTICE_INVITE_PATH, location.origin);
                    url.search = new URLSearchParams({
                      pratica: room.id,
                      spazio: page.spaceId,
                    }).toString();
                    try {
                      await navigator.clipboard.writeText(url.href);
                      setInviteStatus("Link copiato.");
                    } catch {
                      setInviteStatus("Impossibile copiare il link.");
                    }
                  }}
                >
                  Copia link di invito
                </Button>
                <p role="status" className="text-sm text-muted-foreground">
                  {inviteStatus}
                </p>
              </>
            )}
            <ul className="space-y-2">
              {invites.data?.invites.map(({ email, accepted }) => (
                <li
                  key={email}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span>
                    {email} · {accepted ? "Accettato" : "In attesa"}
                  </span>
                  <Button
                    variant="destructive-secondary"
                    size="sm"
                    disabled={revokeInvite.isPending}
                    onClick={() =>
                      revokeInvite.mutate({
                        path: `${path}/invites`,
                        method: "DELETE",
                        data: { email },
                      })
                    }
                  >
                    Revoca
                  </Button>
                </li>
              ))}
            </ul>
            <Result pending={false} error={revokeInvite.error} />
            <ActionForm
              page={page}
              label="Prepara invito"
              submit={(data, save) =>
                save({
                  path: `${path}/invites`,
                  method: "POST",
                  data: { email: formValue(data, "email") },
                })
              }
            >
              <TextField name="email" label="Email dell’ospite" type="email" maxLength={254} />
            </ActionForm>
          </div>
        </details>
      )}
      {aliasRestricted && (
        <p className="text-sm text-muted-foreground">
          Creazione di pratiche, inviti, modelli e nuove fonti non sono disponibili su questo
          indirizzo.
        </p>
      )}
      <Sources
        page={page}
        scope={{ chatId: room.id }}
        editable={!aliasRestricted && workspace.access.member}
      />
    </section>
  );
}

export function Chats({ page, workspace, practiceId }: PageProps & { practiceId: string | null }) {
  const aliasRestricted = workspace.restrictedWebAlias === true;
  const read = usePilotRead<{ chats: Room[] }>(page, "chats");
  const projects = usePilotRead<{ projects: Project[] }>(
    page,
    "projects",
    !aliasRestricted && workspace.access.member,
  );
  const teams = usePilotRead<{ teams: Team[] }>(
    page,
    "teams",
    !aliasRestricted && workspace.access.member,
  );
  const [selected, select] = useState(practiceId);
  const acceptInvite = useMutation({ mutationFn: page.save });
  const [projectId, setProject] = useState<string | null>(null);
  const [teamId, setTeam] = useState<string | null>(null);
  const [agentId, setAgent] = useState<string | null>(null);
  const [practiceSelected, setPractice] = useState(true);
  const practiceProjects =
    projects.data?.projects.filter(({ canCreatePracticeChat }) => canCreatePracticeChat) ?? [];
  const canCreatePracticeChat = practiceProjects.length > 0;
  const practice = canCreatePracticeChat && practiceSelected;
  const selectedProject = practiceProjects.find(({ id }) => id === projectId);
  if (!read.data) return <Result pending={read.isPending} error={read.error} />;
  const room = read.data.chats.find(({ id }) => id === selected);
  const pendingInvite = !room && selected && /^[a-f0-9-]{36}$/i.test(selected);
  return (
    <div className="space-y-5">
      {read.data.chats.length === 0 && !pendingInvite && (
        <p className="text-muted-foreground">Nessuna conversazione di pratica o di squadra.</p>
      )}
      {read.data.chats.length > 0 && (
        <Picker
          label="Conversazione"
          value={room?.id ?? null}
          options={optionsOf(read.data.chats)}
          onChange={select}
        />
      )}
      {room && <RoomDetail page={page} workspace={workspace} room={room} key={room.id} />}
      {!aliasRestricted && pendingInvite && (
        <div className="space-y-2">
          <Button
            disabled={acceptInvite.isPending}
            onClick={() =>
              acceptInvite.mutate({ path: `chats/${selected}/accept-invite`, method: "POST" })
            }
          >
            Accetta invito alla pratica
          </Button>
          <Result pending={false} error={acceptInvite.error} />
        </div>
      )}
      {!aliasRestricted && workspace.access.member && (
        <details>
          <summary className="cursor-pointer font-medium">Nuova conversazione</summary>
          <div className="mt-3">
            <ActionForm
              page={page}
              label="Apri chat"
              disabled={practice ? !selectedProject : !teamId}
              submit={async (data, save) => {
                const room = (await save({
                  path: "chats",
                  method: "POST",
                  data: {
                    name: formValue(data, "name"),
                    practice,
                    projectId: practice ? selectedProject?.id : undefined,
                    teamId: practice ? undefined : teamId,
                    agents: practice && agentId ? [agentId] : undefined,
                  },
                })) as Named;
                select(room.id);
              }}
            >
              <TextField name="name" label="Nome" />
              <Result pending={false} error={projects.error ?? teams.error} />
              {canCreatePracticeChat && (
                <Picker
                  label="Tipo di chat"
                  value={practice ? "practice" : "team"}
                  options={[
                    { value: "practice", label: "Pratica" },
                    { value: "team", label: "Squadra" },
                  ]}
                  onChange={(value) => setPractice(value === "practice")}
                />
              )}
              {practice ? (
                <>
                  <Picker
                    label="Progetto"
                    value={selectedProject?.id ?? null}
                    options={optionsOf(practiceProjects)}
                    onChange={setProject}
                  />
                  <Picker
                    label="Agente (facoltativo)"
                    value={agentId}
                    options={optionsOf(workspace.agents)}
                    onChange={setAgent}
                  />
                </>
              ) : (
                <Picker
                  label="Squadra"
                  value={teamId}
                  options={optionsOf(teams.data?.teams ?? [])}
                  onChange={setTeam}
                />
              )}
            </ActionForm>
          </div>
        </details>
      )}
    </div>
  );
}
