import { useLingui } from "@lingui/react/macro";
import { newClientId } from "@secondfire/core";
import { useState } from "react";
import { Alert, Share } from "react-native";
import { currentApiBase } from "../../lib/api/api";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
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
import type { Project, Team } from "./projects";
import { SecondfireSources } from "./projects";

type Room = Named & { practice: boolean; projectId: string | null; canManageInvites: boolean };
type Message = { id: string; author: string; body: string; replyTo: string | null };
type RoomDetails = { agents: { botId: string; name: string }[]; canAskPractice: boolean };

// compat-shim(after v0.40.0): invites carry the old address, the only one iPhone 1.0.33 accepts.
const PRACTICE_INVITE_PATH = "/app/x/koala-chats";
const PRACTICE_PATHS = [PRACTICE_INVITE_PATH, "/app/x/secondfire-chats"];

export function parsePracticeLink(link: string, origin: string) {
  try {
    const url = new URL(link);
    if (url.origin !== new URL(origin).origin || !PRACTICE_PATHS.includes(url.pathname)) return;
    const chat = url.searchParams.get("pratica");
    const space = url.searchParams.get("spazio");
    if (
      chat &&
      /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(chat) &&
      space &&
      space.length <= 160 &&
      !space.includes("\u0000")
    )
      return { chat, space };
  } catch {
    return;
  }
}

export function PracticeInviteInput({
  open,
}: {
  open: (target: { chat: string; space: string }) => void;
}) {
  const { t } = useLingui();
  return (
    <PilotDisclosure title={t`Apri invito`}>
      <PilotTextAction
        field={t`Link di invito`}
        label={t`Accetta invito alla pratica`}
        maxLength={1024}
        action={async (link) => {
          const target = parsePracticeLink(link, currentApiBase());
          if (!target) throw new Error(t`Link di invito non valido per questo server.`);
          await pilotRequest(target.space, `chats/${target.chat}/accept-invite`, "POST");
          open(target);
        }}
      />
    </PilotDisclosure>
  );
}

export function SecondfirePractices({
  initial,
  space,
  workspace,
  refresh,
}: PilotProps & { initial?: string }) {
  const { t } = useLingui();
  const read = usePilotRead<{ chats: Room[] }>(space, "chats");
  const projects = usePilotRead<{ projects: Project[] }>(
    space,
    "projects",
    workspace.access.member,
  );
  const teams = usePilotRead<{ teams: Team[] }>(space, "teams", workspace.access.member);
  const [selected, select] = useState(initial ?? "");
  if (!read.data) return <PilotStatus pending={read.isPending} error={read.error} />;
  const { chats } = read.data;
  const room = chats.find(({ id }) => id === selected);
  const availableProjects =
    projects.data?.projects.filter(
      ({ id, canCreatePracticeChat }) =>
        canCreatePracticeChat && !chats.some((chat) => chat.practice && chat.projectId === id),
    ) ?? [];
  const availableTeams = teams.data?.teams ?? [];
  return (
    <>
      {chats.length ? (
        <SettingsGroup>
          {chats.map(({ id, name }) => (
            <SettingsRow
              key={id}
              title={name}
              chevron={selected === id ? "down" : "right"}
              onPress={() => select(selected === id ? "" : id)}
            />
          ))}
        </SettingsGroup>
      ) : (
        <SettingsGroup>
          <SettingsRow title={t`Nessuna conversazione di pratica o di squadra.`} />
        </SettingsGroup>
      )}
      {room && (
        <RoomView key={room.id} room={room} space={space} workspace={workspace} refresh={refresh} />
      )}
      {workspace.access.member && availableProjects.length > 0 && (
        <CreateRoom
          practice
          choices={availableProjects}
          label={t`Nuova chat di pratica`}
          space={space}
          workspace={workspace}
          refresh={refresh}
          select={select}
        />
      )}
      {workspace.access.member && availableTeams.length > 0 && (
        <CreateRoom
          choices={availableTeams}
          label={t`Nuova chat di squadra`}
          space={space}
          workspace={workspace}
          refresh={refresh}
          select={select}
        />
      )}
    </>
  );
}

function CreateRoom({
  practice,
  choices,
  label,
  space,
  workspace,
  refresh,
  select,
}: PilotProps & {
  practice?: boolean;
  choices: Named[];
  label: string;
  select: (id: string) => void;
}) {
  const { t } = useLingui();
  const [target, setTarget] = useState("");
  const [agent, setAgent] = useState("");
  return (
    <PilotDisclosure title={label}>
      <SettingsGroup>
        <PilotPicker
          label={practice ? t`Progetto` : t`Squadra`}
          items={choices}
          value={target}
          onChange={setTarget}
        />
        {practice && workspace.agents.length > 0 && (
          <PilotPicker
            label={t`Agente (facoltativo)`}
            items={[{ id: "", name: t`Nessuno` }, ...workspace.agents]}
            value={agent}
            onChange={setAgent}
          />
        )}
      </SettingsGroup>
      {choices.some(({ id }) => id === target) && (
        <PilotTextAction
          label={t`Apri chat`}
          field={t`Nome della conversazione`}
          maxLength={160}
          action={async (name) => {
            const room = await pilotRequest<Room>(space, "chats", "POST", {
              name,
              ...(practice
                ? { practice, projectId: target, agents: agent ? [agent] : [] }
                : { teamId: target }),
            });
            await refresh();
            select(room.id);
          }}
        />
      )}
    </PilotDisclosure>
  );
}

function RoomView({ room, space, workspace, refresh }: PilotProps & { room: Room }) {
  const { t } = useLingui();
  const path = `chats/${room.id}`;
  const messages = usePilotRead<{ messages: Message[] }>(space, `${path}/messages`);
  const details = usePilotRead<RoomDetails>(space, path);
  const [reply, setReply] = useState<Message>();
  if (!messages.data) return <PilotStatus pending={messages.isPending} error={messages.error} />;
  return (
    <>
      <SettingsGroup label={room.name}>
        {messages.data.messages.map((message) => (
          <SettingsRow
            key={message.id}
            title={message.author}
            detail={message.body}
            value={messages.data.messages.find(({ id }) => id === message.replyTo)?.author}
            onPress={() => setReply(message)}
          />
        ))}
        {!messages.data.messages.length && <SettingsRow title={t`Nessun messaggio.`} />}
      </SettingsGroup>
      {reply && (
        <SettingsGroup>
          <SettingsRow
            title={t`Risposta a ${reply.author}`}
            value={t`Annulla`}
            onPress={() => setReply(undefined)}
          />
        </SettingsGroup>
      )}
      <PilotTextAction
        label={t`Invia messaggio`}
        field={t`Messaggio`}
        multiline
        maxLength={8000}
        action={async (body) => {
          await pilotRequest(space, `${path}/messages`, "POST", { body, replyTo: reply?.id });
          setReply(undefined);
          await refresh();
        }}
      />
      {details.data && (
        <RoomModel
          room={room}
          space={space}
          workspace={workspace}
          refresh={refresh}
          details={details.data}
        />
      )}
      <SecondfireSources
        scope={{ chatId: room.id }}
        editable
        practice={room.practice}
        space={space}
        refresh={refresh}
      />
      {room.canManageInvites && space && <Invites room={room} space={space} refresh={refresh} />}
    </>
  );
}

function RoomModel({
  room,
  space,
  workspace,
  refresh,
  details,
}: PilotProps & { room: Room; details: RoomDetails }) {
  const { t } = useLingui();
  const [selected, select] = useState("");
  const [model, setModel] = useState("");
  const [attempt, setAttempt] = useState<{
    question: string;
    botId?: string;
    modelId?: string;
    requestId: string;
  }>();
  const agent = details.agents.find(({ botId }) => botId === selected) ?? details.agents[0];
  const changePractice = room.practice && workspace.access.manage;
  const models = usePilotRead<{ models: { id: string; label: string }[] }>(
    space,
    `models?botId=${encodeURIComponent(agent?.botId ?? "")}`,
    Boolean(agent && (changePractice || !room.practice)),
  );
  const action = usePilotAction();
  if (!agent) return null;
  const choices = models.data?.models.map(({ id, label }) => ({ id, name: label })) ?? [];
  const selectedModel = choices.find(({ id }) => id === model);
  const modelPicker = (
    <SettingsGroup>
      <PilotPicker
        label={t`Agente`}
        items={details.agents.map(({ botId, name }) => ({ id: botId, name }))}
        value={agent.botId}
        onChange={(id) => {
          select(id);
          setModel("");
        }}
      />
      {choices.length > 0 && (
        <PilotPicker label={t`Modello`} items={choices} value={model} onChange={setModel} />
      )}
      {changePractice && selectedModel && (
        <SettingsRow
          title={t`Salva modello`}
          disabled={action.pending}
          onPress={() =>
            void action.run(async () => {
              await pilotRequest(space, `chats/${room.id}/model`, "PUT", {
                botId: agent.botId,
                modelId: selectedModel.id,
              });
              await refresh();
            })
          }
        />
      )}
    </SettingsGroup>
  );
  const showQuestion = room.practice ? details.canAskPractice : workspace.access.member;
  return (
    <>
      {changePractice && (
        <PilotDisclosure title={t`Modello per la pratica`}>{modelPicker}</PilotDisclosure>
      )}
      {showQuestion && (
        <PilotDisclosure title={t`Chiedi all’agente`}>
          {!room.practice && modelPicker}
          {(room.practice || selectedModel) && (
            <PilotTextAction
              label={t`Chiedi all’agente`}
              field={t`Domanda`}
              maxLength={8000}
              multiline
              action={async (question) => {
                const botId = room.practice ? undefined : agent.botId;
                const modelId = room.practice ? undefined : selectedModel?.id;
                const data =
                  attempt &&
                  attempt.question === question &&
                  attempt.botId === botId &&
                  attempt.modelId === modelId
                    ? attempt
                    : { question, botId, modelId, requestId: newClientId() };
                setAttempt(data);
                await pilotRequest(space, `chats/${room.id}/answers`, "POST", data);
                setAttempt(undefined);
                await refresh();
              }}
            />
          )}
        </PilotDisclosure>
      )}
    </>
  );
}

function Invites({
  room,
  space,
  refresh,
}: {
  room: Room;
  space: string;
  refresh: () => Promise<void>;
}) {
  const { t } = useLingui();
  const path = `chats/${room.id}/invites`;
  const read = usePilotRead<{ invites: { email: string; accepted: boolean }[] }>(space, path);
  const action = usePilotAction();
  return (
    <PilotDisclosure title={t`Inviti alla pratica`}>
      <PilotStatus pending={read.isPending} error={read.error} />
      <SettingsGroup>
        {read.data?.invites.map(({ email, accepted }) => (
          <SettingsRow
            key={email}
            title={email}
            value={accepted ? t`Accettato` : t`In attesa`}
            disabled={action.pending}
            onPress={() =>
              Alert.alert(email, undefined, [
                { text: t`Annulla`, style: "cancel" },
                {
                  text: t`Revoca invito`,
                  style: "destructive",
                  onPress: () =>
                    void action.run(async () => {
                      await pilotRequest(space, path, "DELETE", { email });
                      await refresh();
                    }),
                },
              ])
            }
          />
        ))}
        {read.data?.invites.some(({ accepted }) => !accepted) && (
          <SettingsRow
            title={t`Condividi link di invito`}
            onPress={() =>
              void action.run(async () => {
                const url = new URL(PRACTICE_INVITE_PATH, currentApiBase());
                url.search = new URLSearchParams({ pratica: room.id, spazio: space }).toString();
                await Share.share({ message: url.href });
              })
            }
          />
        )}
      </SettingsGroup>
      <PilotTextAction
        label={t`Prepara invito`}
        field={t`Email della persona invitata`}
        email
        maxLength={254}
        action={async (email) => {
          await pilotRequest(space, path, "POST", { email });
          await refresh();
        }}
      />
    </PilotDisclosure>
  );
}
