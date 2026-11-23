import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaChatCandidate,
  KoalaChatFeature,
  KoalaChatShareResult,
  KoalaChatSharing,
} from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import {
  KOALA_ACCESS_NOTE,
  KoalaAccessAvatar,
  KoalaAccessDialog,
  useKoalaAccessMutation,
} from "../../components/koala-access-ui";
import type { RpcClient } from "../../lib/query/rpc";
import {
  KoalaChatAgentPicker,
  KoalaChatAgentsSection,
  useKoalaChatAgents,
} from "./koala-chats-agents";
import { KoalaJohnnyFollowSwitch } from "./koala-johnny-follow";
import { KoalaTableSentence } from "./koala-officina-parts";

const key = (row: { kind: string; id: string }) => `${row.kind}:${row.id}`;
export function KoalaChatSharingSheet({
  view,
  agentName,
  api,
  onClose,
  onSaved,
  onLeft,
}: {
  view: KoalaChatSharing;
  agentName: string;
  api: RpcClient["koalaChats"];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  onLeft: () => void;
}) {
  const { t, i18n } = useLingui();
  const mutation = useKoalaAccessMutation();
  const candidateId = useId();
  const [selected, setSelected] = useState(
    view.recipients
      .filter((row) => !row.leftAt)
      .map((row) => (row.kind === "everyone" ? { ...row, name: t`Everyone in the company` } : row)),
  );
  const [readded, setReadded] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [remove, setRemove] = useState<KoalaChatCandidate | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [warning, setWarning] = useState<KoalaChatShareResult | null>(null);
  // Koala fork, agenti nella chat: agents join or leave at once, outside Save.
  const agents = useKoalaChatAgents(view, api, onSaved);
  const [pickingAgent, setPickingAgent] = useState(false);
  const owner = view.chat.ownerName;
  const dirty =
    JSON.stringify(selected.map(key).sort()) !==
      JSON.stringify(
        view.recipients
          .filter((row) => !row.leftAt)
          .map(key)
          .sort(),
      ) || readded.length > 0;
  const privacy =
    view.privacy.policy === "nobody"
      ? ""
      : view.privacy.policy === "owner"
        ? t`The owner can also read it.`
        : t`The owner and administrators can also read it.`;
  const names = new Intl.ListFormat(i18n.locale || "en", {
    style: "long",
    type: "conjunction",
  }).format(selected.map((row) => (row.kind === "team" ? t`the ${row.name} team` : row.name)));
  const labels: Record<KoalaChatFeature, string> = {
    actions: t`Actions performed`,
    email: t`An email sent`,
    files: t`Files changed`,
    computer: t`The agent's computer`,
    instructions: t`The agent's instructions`,
    memory: t`The agent's memory`,
    activity: t`The agent's activity`,
  };
  const save = (warningToken?: string) =>
    mutation.run(async () => {
      const result = await api.setSharing({
        threadId: view.chat.threadId,
        version: view.chat.version,
        recipients: selected.map(({ kind, id }) => ({ kind, id })),
        readdUserIds: readded,
        warningToken,
        preview: false,
      });
      if (!result.saved) {
        setWarning(result);
        return;
      }
      await onSaved();
      onClose();
    });
  if (pickingAgent)
    return (
      <KoalaChatAgentPicker view={view} agents={agents} onClose={() => setPickingAgent(false)} />
    );
  if (remove)
    return (
      <KoalaAccessDialog
        touchRows
        title={t`Remove this chat from ${remove.name}?`}
        onClose={() => setRemove(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setRemove(null)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              onClick={() => {
                setSelected((rows) => rows.filter((row) => key(row) !== key(remove)));
                setRemove(null);
              }}
            >
              <Trans>Remove</Trans>
            </Button>
          </>
        }
      >
        <p className="text-body text-muted-foreground">
          <Trans>{remove.name} will no longer see it. Their messages remain in the chat.</Trans>
        </p>
      </KoalaAccessDialog>
    );
  if (leaving)
    return (
      <KoalaAccessDialog
        touchRows
        title={t`Leave this chat?`}
        busy={mutation.busy}
        error={mutation.error}
        onClose={() => setLeaving(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setLeaving(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              disabled={mutation.busy}
              onClick={() =>
                void mutation.run(async () => {
                  await api.leave({ threadId: view.chat.threadId });
                  await onSaved();
                  onLeft();
                })
              }
            >
              <Trans>Leave</Trans>
            </Button>
          </>
        }
      >
        <p className="text-body text-muted-foreground">
          <Trans>
            You will no longer see it. Your messages remain, and {owner} will see that you left.
          </Trans>
        </p>
      </KoalaAccessDialog>
    );
  if (warning)
    return (
      <KoalaAccessDialog
        touchRows
        title={
          warning.warnings.length
            ? t`This chat contains answers made with things others do not have`
            : t`Review earlier answers before sharing`
        }
        onClose={() => setWarning(null)}
        busy={mutation.busy}
        error={mutation.error}
        footer={
          <div data-koala-touch-rows className="flex w-full flex-col gap-2 sm:flex-row-reverse">
            <Button
              disabled={mutation.busy}
              onClick={() => void save(warning.warningToken ?? undefined)}
            >
              <Trans>Share anyway</Trans>
            </Button>
            <Button variant="outline" onClick={() => setWarning(null)}>
              <Trans>Cancel</Trans>
            </Button>
          </div>
        }
      >
        {warning.warnings.length ? (
          <p className="text-body text-muted-foreground">
            <Trans>
              Here, {agentName} worked with your access. {names} will read these answers, even if{" "}
              {agentName} would not give them those answers.
            </Trans>
          </p>
        ) : null}
        {warning.provenance === "unrecorded" ? (
          <p className="text-body text-muted-foreground">
            <Trans>
              This chat also contains earlier answers whose use of the agent's tools and context was
              not recorded.
            </Trans>
          </p>
        ) : null}
        <div className={KOALA_ACCESS_NOTE}>
          {warning.warnings.map((row) => (
            <div className="flex justify-between gap-4 py-2" key={row.feature}>
              <span>{labels[row.feature]}</span>
              <span className="whitespace-nowrap">
                <Trans>{row.responses} answers</Trans>
              </span>
            </div>
          ))}
        </div>
      </KoalaAccessDialog>
    );
  if (adding) {
    const candidates = view.candidates.filter((row) =>
      row.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
    );
    return (
      <KoalaAccessDialog
        touchRows
        title={t`Add teams or people`}
        onClose={() => setAdding(false)}
        footer={
          <Button onClick={() => setAdding(false)}>
            <Trans>Done</Trans>
          </Button>
        }
      >
        <input
          aria-label={t`Search teams or people`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t`Search teams or people`}
          className="h-11 w-full rounded-xl border border-border bg-background px-3 text-body"
        />
        {(["team", "user", "hidden"] as const).map((section) => (
          <section key={section}>
            <h3 className="mb-2 text-body-sm text-muted-foreground">
              {section === "team"
                ? t`Teams`
                : section === "user"
                  ? t`People`
                  : t`They cannot see ${agentName}`}
            </h3>
            {candidates
              .filter((row) =>
                section === "hidden" ? !row.eligible : row.eligible && row.kind === section,
              )
              .map((row) => (
                <label
                  key={key(row)}
                  htmlFor={`${candidateId}:${key(row)}`}
                  className={`flex min-h-12 items-center gap-3 py-2 ${!row.eligible ? "text-muted-foreground opacity-50" : "cursor-pointer"}`}
                >
                  <KoalaAccessAvatar name={row.name} kind={row.kind} />
                  <span className="min-w-0 flex-1 truncate">{row.name}</span>
                  <input
                    id={`${candidateId}:${key(row)}`}
                    disabled={!row.eligible}
                    type="checkbox"
                    className="size-4 accent-foreground"
                    checked={selected.some((item) => key(item) === key(row))}
                    onChange={(event) => {
                      setSelected((items) =>
                        event.target.checked
                          ? [...items, row]
                          : items.filter((item) => key(item) !== key(row)),
                      );
                      if (event.target.checked && row.leftAt) setReadded((ids) => [...ids, row.id]);
                    }}
                  />
                </label>
              ))}
          </section>
        ))}
      </KoalaAccessDialog>
    );
  }
  return (
    <KoalaAccessDialog
      touchRows
      title={
        view.chat.table
          ? t`Who is at this table`
          : view.chat.owned
            ? t`Share this chat`
            : t`Who can read this chat`
      }
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        view.chat.owned ? (
          <>
            <Button variant="outline" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button disabled={!dirty || mutation.busy} onClick={() => void save()}>
              <Trans>Save</Trans>
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>
            <Trans>Close</Trans>
          </Button>
        )
      }
    >
      <h3 className="text-body font-medium">
        <Trans>Who can read it</Trans>{" "}
        <span className="ms-2 text-muted-foreground">{selected.length + 1}</span>
      </h3>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <KoalaAccessAvatar name={owner} />
          <span className="flex-1">
            {owner}
            {view.chat.owned ? (
              <span className="ms-2 text-muted-foreground">
                <Trans>you</Trans>
              </span>
            ) : null}
          </span>
          <span className="text-body-sm text-muted-foreground">
            {view.chat.owned ? <Trans>You opened it</Trans> : <Trans>Opened it</Trans>}
          </span>
        </div>
        {selected.map((row) => (
          <div key={key(row)} data-koala-touch-rows className="flex items-center gap-3">
            <KoalaAccessAvatar name={row.name} kind={row.kind} />
            <div className="min-w-0 flex-1">
              <p className="truncate">
                {row.kind === "everyone" ? t`Everyone in the company` : row.name}
              </p>
              {row.kind === "team" ? (
                <p className="text-body-sm text-muted-foreground">
                  <Trans>{row.people} people</Trans>
                </p>
              ) : null}
            </div>
            {view.chat.owned ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRemove(row)}
                aria-label={t`Remove ${row.name}`}
              >
                <Trans>Remove</Trans>
              </Button>
            ) : null}
          </div>
        ))}
        {view.departed
          .filter((row) => !readded.includes(row.id))
          .map((row) => (
            <div key={key(row)} className="flex items-center gap-3 text-muted-foreground">
              <KoalaAccessAvatar name={row.name} />
              <div>
                <p>{row.name}</p>
                <p className="text-body-sm">
                  <Trans>Left this chat</Trans> ·{" "}
                  {row.leftAt ? new Date(row.leftAt).toLocaleDateString(i18n.locale || "en") : ""}
                </p>
              </div>
            </div>
          ))}
        {view.chat.owned ? (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border p-3 text-start text-body"
          >
            <Plus size={18} />
            <Trans>Add teams or people</Trans>
          </button>
        ) : null}
      </div>
      <KoalaChatAgentsSection
        view={view}
        agentName={agentName}
        agents={agents}
        onPick={() => setPickingAgent(true)}
      />
      {/* Koala fork, Officina (23/11/2026): the sheet of a table says what a table is. */}
      {view.chat.table ? (
        <p data-koala-table-sentence="" className={KOALA_ACCESS_NOTE}>
          <KoalaTableSentence />
        </p>
      ) : null}
      {/* Koala fork, «Johnny segue questa chat» (22/11/2026): only where Johnny is in the chat. */}
      <KoalaJohnnyFollowSwitch threadId={view.chat.threadId} />
      <p className={KOALA_ACCESS_NOTE}>
        {view.chat.owned ? (
          selected.length ? (
            <Trans>
              You and {names} can read the whole chat, including earlier messages. Everyone writes
              to {agentName} with their own access.
            </Trans>
          ) : (
            <Trans>Only you read this chat.</Trans>
          )
        ) : (
          <Trans>
            You can all read the whole chat. Everyone writes to {agentName} with their own access.
            Only {owner} can change its sharing.
          </Trans>
        )}{" "}
        {privacy}
      </p>
      {!view.chat.owned && !view.chat.oversight && view.chat.kind === "personal" ? (
        <button
          type="button"
          data-koala-touch
          className="text-body underline underline-offset-4"
          onClick={() => setLeaving(true)}
        >
          <Trans>Leave this chat</Trans>
        </button>
      ) : null}
    </KoalaAccessDialog>
  );
}
