import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaPracticeCandidateDto,
  KoalaPracticeDto,
  KoalaPracticeRoleName,
} from "@rakazo/contracts";
import { Button, toast, useSidebar } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, MessagesSquare } from "lucide-react";
import { useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useMatch } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { PracticeChat } from "../practice-chat/PracticeChat";

/** Koala fork, memoria fase 2: the minimal practices (pratiche) screen. */
export const KOALA_PRACTICES_PATH = "/app/practices";

export function useKoalaPracticesRoute() {
  return Boolean(useMatch(KOALA_PRACTICES_PATH));
}

export function KoalaPractices({
  card = false,
  navigate,
  setMobileSidebarOpen,
}: {
  card?: boolean;
  navigate: NavigateFunction;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const active = useKoalaPracticesRoute();
  if (card)
    return (
      <PracticesCard
        active={active}
        onOpen={() => {
          setMobileSidebarOpen(false);
          navigate(KOALA_PRACTICES_PATH);
        }}
      />
    );
  return active ? <PracticesPage /> : null;
}

function PracticesCard({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const { t } = useLingui();
  const { state, isMobile } = useSidebar();
  const mini = state === "collapsed" && !isMobile;
  const label = t`Practices`;
  return (
    <button
      data-testid="sidebar-practices"
      type="button"
      title={mini ? label : undefined}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      className={`mx-2.5 mb-1.5 flex h-11 shrink-0 items-center gap-3.5 rounded-xl px-3.5 font-medium hover:bg-sidebar-accent ${active ? "bg-sidebar-accent" : ""} ${mini ? "justify-center px-0" : ""}`}
    >
      <span className="grid size-8 place-items-center">
        <FolderOpen size={18} />
      </span>
      {!mini ? <span className="flex-1 text-left">{label}</span> : null}
    </button>
  );
}

function useRoleLabel() {
  const { t } = useLingui();
  return (role: KoalaPracticeRoleName) =>
    role === "consultant" ? t`Consultant` : role === "guest" ? t`Guest` : t`Company person`;
}

export function PracticesPage() {
  const rpc = useSpaceRpc();
  // Koala fork, chat di pratica: the practice's chat with the accountant, opened from its card.
  const [chat, setChat] = useState<string | null>(null);
  if (chat)
    return <PracticeChat rpc={rpc} target={{ practiceId: chat }} onBack={() => setChat(null)} />;
  return <PracticesList onChat={setChat} />;
}

function PracticesList({ onChat }: { onChat: (practiceId: string) => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [showArchived, setShowArchived] = useState(false);
  const list = useQuery(
    queries.practices.list.queryOptions({ input: { includeArchived: showArchived } }),
  );
  return (
    <section className="min-h-0 flex-1 overflow-auto bg-background">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-medium text-foreground text-heading3">
            <Trans>Practices</Trans>
          </h1>
          <p className="text-muted-foreground text-body-sm">
            <Trans>
              A practice belongs to one client. Only the people assigned to it, the owner and the
              administrators see it. Guests and consultants see it only when invited.
            </Trans>
          </p>
        </header>
        <NewPracticeForm />
        <label className="flex items-center gap-2 text-body-sm">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
          />
          <Trans>Show archived practices</Trans>
        </label>
        {list.isError ? (
          <p role="alert">{t`Could not load practices.`}</p>
        ) : !list.data ? (
          <p>
            <Trans>Loading…</Trans>
          </p>
        ) : list.data.practices.length ? (
          <ul className="flex flex-col gap-4" aria-label={t`Practices`}>
            {list.data.practices.map((practice) => (
              <li key={practice.id}>
                <PracticeCard practice={practice} onChat={() => onChat(practice.id)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            <Trans>No practices yet.</Trans>
          </p>
        )}
      </div>
    </section>
  );
}

function NewPracticeForm() {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const [clientName, setClientName] = useState("");
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const ready = clientName.trim() && title.trim() && !pending;
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border p-4"
      aria-label={t`New practice`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setPending(true);
        void rpc.practices
          .create({ clientName: clientName.trim(), title: title.trim() })
          .then(async () => {
            setClientName("");
            setTitle("");
            await client.invalidateQueries({ queryKey: queries.practices.key() });
            toast.success(t`Practice opened`);
          })
          .catch(() => toast.error(t`Could not open the practice.`))
          .finally(() => setPending(false));
      }}
    >
      <h2 className="font-medium">
        <Trans>New practice</Trans>
      </h2>
      <label className="flex flex-col gap-1 text-body-sm">
        <Trans>Client</Trans>
        <input
          className="rounded-md border px-3 py-2"
          value={clientName}
          maxLength={200}
          onChange={(event) => setClientName(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-body-sm">
        <Trans>Practice title</Trans>
        <input
          className="rounded-md border px-3 py-2"
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <div>
        <Button type="submit" disabled={!ready}>
          <Trans>Open practice</Trans>
        </Button>
      </div>
    </form>
  );
}

function PracticeCard({ practice, onChat }: { practice: KoalaPracticeDto; onChat: () => void }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const roleLabel = useRoleLabel();
  const [pending, setPending] = useState(false);
  const archived = practice.status === "archived";
  const refresh = () => client.invalidateQueries({ queryKey: queries.practices.key() });
  const act = (work: () => Promise<unknown>, done: string) => {
    setPending(true);
    void work()
      .then(async () => {
        await refresh();
        toast.success(done);
      })
      .catch(() => toast.error(t`Could not update the practice.`))
      .finally(() => setPending(false));
  };
  return (
    <article className="flex flex-col gap-3 rounded-xl border p-4" aria-label={practice.title}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">{practice.title}</h2>
          <p className="text-muted-foreground text-body-sm">{practice.clientName}</p>
        </div>
        <div className="flex items-center gap-2">
          {archived ? (
            <span className="rounded-full border px-2 py-0.5 text-label">
              <Trans>Archived</Trans>
            </span>
          ) : null}
          <Button variant="outline" size="sm" onClick={onChat}>
            <MessagesSquare size={16} />
            <Trans>Chat with the accountant</Trans>
          </Button>
        </div>
      </header>
      <ul className="flex flex-col gap-1" aria-label={t`People on this practice`}>
        {practice.members.map((member) => (
          <li key={member.userId} className="flex items-center justify-between gap-2 text-body-sm">
            <span>
              {member.name}{" "}
              <span className="text-muted-foreground">· {roleLabel(member.role)}</span>
            </span>
            {practice.canManage && !archived ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  act(
                    () =>
                      rpc.practices.removePerson({
                        practiceId: practice.id,
                        userId: member.userId,
                      }),
                    t`Person removed from the practice`,
                  )
                }
              >
                <Trans>Remove</Trans>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {practice.canManage && !archived ? (
        <AddPerson practiceId={practice.id} disabled={pending} onAdd={act} />
      ) : null}
      {practice.canManage ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              act(
                () => rpc.practices.setArchived({ practiceId: practice.id, archived: !archived }),
                archived ? t`Practice reopened` : t`Practice archived`,
              )
            }
          >
            {archived ? <Trans>Reopen</Trans> : <Trans>Archive</Trans>}
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function AddPerson({
  practiceId,
  disabled,
  onAdd,
}: {
  practiceId: string;
  disabled: boolean;
  onAdd: (work: () => Promise<unknown>, done: string) => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const roleLabel = useRoleLabel();
  const candidates = useQuery(queries.practices.candidates.queryOptions({ input: { practiceId } }));
  const [chosen, setChosen] = useState("");
  const people: KoalaPracticeCandidateDto[] = candidates.data?.people ?? [];
  const person = people.find((candidate) => candidate.userId === chosen);
  if (!people.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={t`Person to add`}
        className="rounded-md border px-2 py-1 text-body-sm"
        value={chosen}
        onChange={(event) => setChosen(event.target.value)}
      >
        <option value="">{t`Choose a person`}</option>
        {people.map((candidate) => (
          <option key={candidate.userId} value={candidate.userId}>
            {candidate.name} · {roleLabel(candidate.role)}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        disabled={disabled || !person}
        onClick={() => {
          if (!person) return;
          setChosen("");
          onAdd(
            () => rpc.practices.addPerson({ practiceId, userId: person.userId, role: person.role }),
            person.role === "member" ? t`Person assigned` : t`Invitation added`,
          );
        }}
      >
        {person && person.role !== "member" ? <Trans>Invite</Trans> : <Trans>Assign</Trans>}
      </Button>
    </div>
  );
}
