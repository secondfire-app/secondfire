import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaChatSharing } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { Plus } from "lucide-react";
import { useState } from "react";
import {
  KOALA_ACCESS_NOTE,
  KoalaAccessAvatar,
  KoalaAccessDialog,
} from "../../components/koala-access-ui";
import type { RpcClient } from "../../lib/query/rpc";

/** The names an add refusal carries: the people who see the chat but cannot use the agent. */
function refusedNames(cause: unknown): string[] | null {
  const names = (cause as { data?: { names?: unknown } } | null)?.data?.names;
  return Array.isArray(names) && names.every((name) => typeof name === "string") ? names : null;
}

/**
 * Koala fork, agenti nella chat (21/11/2026), request of the owner: «se clicco su condivisa non
 * posso aggiungere agenti». The same server functions as the agent's add_chat_agent tool: only
 * the chat's owner adds or removes, only an agent everyone who sees the chat can use, and a line
 * in the chat says so.
 */
export function useKoalaChatAgents(
  view: KoalaChatSharing,
  api: RpcClient["koalaChats"],
  onChanged: () => Promise<unknown>,
) {
  const { t, i18n } = useLingui();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = (names: string[]) =>
    new Intl.ListFormat(i18n.locale || "en", { style: "long", type: "conjunction" }).format(names);
  const change = async (action: () => Promise<unknown>, agent: string) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (cause) {
      const names = refusedNames(cause);
      const who = names ? list(names) : "";
      setError(
        names
          ? t`${agent} was not added: ${who} can read this chat but cannot use ${agent}.`
          : t`Could not change the agents of this chat.`,
      );
      return false;
    } finally {
      setBusy(false);
    }
  };
  const threadId = view.chat.threadId;
  return {
    busy,
    error,
    clearError: () => setError(null),
    add: (agent: { id: string; name: string }) =>
      change(() => api.addAgent({ threadId, botId: agent.id }), agent.name),
    remove: (agent: { id: string; name: string }) =>
      change(() => api.removeAgent({ threadId, botId: agent.id }), agent.name),
    // Koala fork, team: a whole team joins or leaves, with the same rules.
    addTeam: (team: { id: string; name: string }) =>
      change(() => api.addTeam({ threadId, teamId: team.id }), team.name),
    removeTeam: (team: { id: string; name: string }) =>
      change(() => api.removeTeam({ threadId, teamId: team.id }), team.name),
  };
}

type Agents = ReturnType<typeof useKoalaChatAgents>;

/** The agents in the chat, in the Share sheet; only the owner can change them. */
export function KoalaChatAgentsSection({
  view,
  agentName,
  agents,
  onPick,
}: {
  view: KoalaChatSharing;
  agentName: string;
  agents: Agents;
  onPick: () => void;
}) {
  const { t } = useLingui();
  const owned = view.chat.owned;
  return (
    <section data-koala-chat-agents className="space-y-3">
      <h3 className="text-body font-medium">
        <Trans>Agents</Trans>{" "}
        <span className="ms-2 text-muted-foreground">
          {view.agents.length + view.teams.length + 1}
        </span>
      </h3>
      <div className="flex items-center gap-3">
        <KoalaAccessAvatar name={agentName} />
        <span className="min-w-0 flex-1 truncate">{agentName}</span>
        <span className="text-body-sm text-muted-foreground">
          <Trans>This chat's agent</Trans>
        </span>
      </div>
      {view.agents.map((agent) => (
        <div key={agent.id} data-koala-touch-rows className="flex items-center gap-3">
          <KoalaAccessAvatar name={agent.name} />
          <span className="min-w-0 flex-1 truncate">{agent.name}</span>
          {owned ? (
            <Button
              variant="outline"
              size="sm"
              disabled={agents.busy}
              aria-label={t`Remove ${agent.name} from this chat`}
              onClick={() => void agents.remove(agent)}
            >
              <Trans>Remove</Trans>
            </Button>
          ) : null}
        </div>
      ))}
      {view.teams.map((team) => (
        <div key={team.id} data-koala-touch-rows className="flex items-center gap-3">
          <KoalaAccessAvatar name={team.name} kind="team" />
          <span className="min-w-0 flex-1 truncate">{team.name}</span>
          {view.chat.team?.id === team.id ? (
            <span className="text-body-sm text-muted-foreground">
              <Trans>This chat's team</Trans>
            </span>
          ) : owned ? (
            <Button
              variant="outline"
              size="sm"
              disabled={agents.busy}
              aria-label={t`Remove ${team.name} from this chat`}
              onClick={() => void agents.removeTeam(team)}
            >
              <Trans>Remove</Trans>
            </Button>
          ) : null}
        </div>
      ))}
      {owned ? (
        <button
          type="button"
          onClick={() => {
            agents.clearError();
            onPick();
          }}
          className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border p-3 text-start text-body"
        >
          <Plus size={18} />
          <Trans>Add an agent</Trans>
        </button>
      ) : null}
      {agents.error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {agents.error}
        </p>
      ) : null}
    </section>
  );
}

/** The other agents the owner can use; one tap adds it, unless someone reading cannot use it. */
export function KoalaChatAgentPicker({
  view,
  agents,
  onClose,
}: {
  view: KoalaChatSharing;
  agents: Agents;
  onClose: () => void;
}) {
  const { t } = useLingui();
  return (
    <KoalaAccessDialog
      touchRows
      title={t`Add an agent to this chat`}
      busy={agents.busy}
      error={agents.error}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
      }
    >
      {view.teamChoices.length ? (
        <section className="space-y-1">
          <h3 className="text-body-sm text-muted-foreground">
            <Trans>Teams</Trans>
          </h3>
          {view.teamChoices.map((team) => (
            <button
              key={team.id}
              type="button"
              data-koala-touch
              disabled={agents.busy}
              className="flex min-h-12 w-full items-center gap-3 py-2 text-start"
              onClick={() => void agents.addTeam(team).then((done) => done && onClose())}
            >
              <KoalaAccessAvatar name={team.name} kind="team" />
              <span className="min-w-0 flex-1 truncate">{team.name}</span>
              <Plus size={18} aria-hidden />
            </button>
          ))}
          <h3 className="pt-2 text-body-sm text-muted-foreground">
            <Trans>Agents</Trans>
          </h3>
        </section>
      ) : null}
      {view.agentChoices.length ? (
        view.agentChoices.map((agent) => (
          <button
            key={agent.id}
            type="button"
            data-koala-touch
            disabled={agents.busy}
            className="flex min-h-12 w-full items-center gap-3 py-2 text-start"
            onClick={() => void agents.add(agent).then((done) => done && onClose())}
          >
            <KoalaAccessAvatar name={agent.name} />
            <span className="min-w-0 flex-1 truncate">{agent.name}</span>
            <Plus size={18} aria-hidden />
          </button>
        ))
      ) : (
        <p className="text-body text-muted-foreground">
          <Trans>There is no other agent you can use.</Trans>
        </p>
      )}
      <p className={KOALA_ACCESS_NOTE}>
        <Trans>
          Everyone who can read this chat must be able to use the agent. The chat shows who added
          it.
        </Trans>
      </p>
    </KoalaAccessDialog>
  );
}
