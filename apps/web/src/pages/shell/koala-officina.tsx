import { Trans, useLingui } from "@lingui/react/macro";
import { Input, Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Wrench } from "lucide-react";
import { useContext, useEffect, useId, useState } from "react";
import { KoalaAccessDialog, KoalaAccessFooter } from "../../components/koala-access-ui";
import { useSpaceQueries } from "../../lib/query/query";
import { KoalaChatItem, KoalaChatPlacesContext } from "./koala-chat-actions";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaAgentRow } from "./koala-menu";
import {
  KOALA_OFFICINA_NAME,
  KoalaDuo,
  KoalaJohnnyKoala,
  KoalaTableSentence,
} from "./koala-officina-parts";

/** The tables this person reads, with the last message of each: follows the chat list. */
export function useKoalaOfficina() {
  const queries = useSpaceQueries();
  const state = useKoalaChatsContext();
  const client = useQueryClient();
  const overview = useQuery(
    queries.koalaOfficina.overview.queryOptions({
      input: {},
      enabled: Boolean(state?.enabled),
      staleTime: 0,
      retry: false,
    }),
  );
  // A table made, a chat that became one, a new message: the chat list is read again, and the
  // tables' last messages with it.
  const listedAt = state?.list.dataUpdatedAt;
  useEffect(() => {
    if (!listedAt) return;
    void client.invalidateQueries({ queryKey: queries.koalaOfficina.key() });
  }, [client, listedAt, queries]);
  return { state, overview };
}

/**
 * The section at the top of the sidebar, above «Approvazioni». It is there for whoever has a
 * table or may make one; a person who can do neither does not see it.
 */
export function KoalaOfficina() {
  const { t, i18n } = useLingui();
  const { state, overview } = useKoalaOfficina();
  const { bots } = useContext(KoalaChatPlacesContext);
  const size = useKoalaAgentRow().avatar(false, false);
  const [creating, setCreating] = useState(false);
  if (!state || !overview.data?.enabled) return null;
  const tables = state.tables
    .filter((chat) => !chat.archived)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const mayCreate =
    overview.data.canCreate && Boolean(state.list.data?.agents.some((agent) => agent.canCreate));
  if (!tables.length && !mayCreate) return null;
  const name = i18n._(KOALA_OFFICINA_NAME);
  const previews = new Map(overview.data.tables.map((row) => [row.threadId, row]));
  return (
    <section data-koala-officina="" data-koala-pinned-chats="" aria-label={name}>
      <h2>
        <span>
          <Wrench aria-hidden="true" />
          {name}
        </span>
        {mayCreate ? (
          <button
            type="button"
            data-koala-officina-new=""
            data-koala-press=""
            aria-label={t`New table`}
            onClick={() => setCreating(true)}
          >
            <Plus aria-hidden="true" />
          </button>
        ) : null}
      </h2>
      {tables.length ? (
        <ul data-koala-chat-list="">
          {tables.map((chat) => {
            const last = previews.get(chat.threadId);
            const line = last?.text ? (last.by ? `${last.by}: ${last.text}` : last.text) : "";
            return (
              <li key={chat.threadId}>
                <KoalaChatItem
                  chat={chat}
                  who={line}
                  placed
                  lead={<KoalaDuo bot={bots.find((bot) => bot.id === chat.botId)} size={size} />}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <button
          type="button"
          data-koala-officina-empty=""
          data-koala-press=""
          onClick={() => setCreating(true)}
        >
          <span data-koala-officina-empty-koala="">
            <KoalaJohnnyKoala size={Math.round(size * 0.7)} />
          </span>
          <span>
            <Trans>No tables yet. Create the first one.</Trans>
          </span>
        </button>
      )}
      {creating ? (
        <KoalaNewTable people={overview.data.people} onClose={() => setCreating(false)} />
      ) : null}
    </section>
  );
}

/**
 * «Nuovo tavolo»: a title, the agent (the space's coordinator to begin with), the people. Johnny
 * is always there and always follows: the two lines say so and cannot be changed from here.
 */
function KoalaNewTable({
  people,
  onClose,
}: {
  people: ReadonlyArray<{ id: string; name: string; johnny: boolean }>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const { bots } = useContext(KoalaChatPlacesContext);
  const titleId = useId();
  const agentId = useId();
  const agents = (state?.list.data?.agents ?? []).filter((agent) => agent.canCreate);
  const coordinator = agents.find(
    (agent) =>
      bots
        .find((bot) => bot.id === agent.id)
        ?.koalaRole?.trim()
        .toLowerCase() === "coordinatore",
  );
  const [title, setTitle] = useState("");
  const [botId, setBotId] = useState(coordinator?.id ?? agents[0]?.id ?? "");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  const others = people.filter((person) => !person.johnny);
  const ready = title.trim().length > 0 && Boolean(botId);
  const create = () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    void state.rpc.koalaOfficina
      .create({ title: title.trim(), botId, people: [...chosen] })
      .then(async (made) => {
        await state.refresh();
        onClose();
        state.onSelect(made.botId, made.threadId);
      })
      .catch((cause: unknown) => {
        const refused = cause instanceof Error && /can use this agent/.test(cause.message);
        setError(
          refused
            ? t`Choose only people who can use this agent.`
            : t`The table could not be created. Try again.`,
        );
        setBusy(false);
      });
  };
  return (
    <KoalaAccessDialog
      title={t`New table`}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={create}
          busy={busy}
          disabled={!ready}
          label={t`Create table`}
        />
      }
    >
      <div data-koala-officina-form="">
        <label htmlFor={titleId}>
          <Trans>Table title</Trans>
        </label>
        <Input
          id={titleId}
          data-testid="koala-officina-title"
          value={title}
          maxLength={160}
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) create();
          }}
        />
        <label htmlFor={agentId}>
          <Trans>Agent</Trans>
        </label>
        <select
          id={agentId}
          data-testid="koala-officina-agent"
          value={botId}
          onChange={(event) => setBotId(event.target.value)}
        >
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
        <fieldset>
          <legend>
            <Trans>People</Trans>
          </legend>
          <ul>
            <li data-koala-officina-johnny="">
              <KoalaJohnnyKoala size={28} />
              <span>Johnny</span>
              <small>
                <Trans>Always at the table</Trans>
              </small>
            </li>
            {others.map((person) => (
              <li key={person.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.has(person.id)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(person.id);
                      else next.delete(person.id);
                      setChosen(next);
                    }}
                  />
                  <span>{person.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div data-koala-officina-follows="">
          <span>
            <Trans>Johnny follows this table</Trans>
          </span>
          <Switch checked disabled aria-label={t`Johnny follows this table`} />
        </div>
        <p>
          <KoalaTableSentence />
        </p>
      </div>
    </KoalaAccessDialog>
  );
}
