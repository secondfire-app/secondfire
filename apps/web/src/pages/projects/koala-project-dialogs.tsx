import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaPracticeCandidateDto, KoalaProjectDto } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

const sameName = (a: string, b: string) =>
  a.replace(/\s+/g, " ").trim().toLocaleLowerCase("it") ===
  b.replace(/\s+/g, " ").trim().toLocaleLowerCase("it");

function useRefresh() {
  const queries = useSpaceQueries();
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: queries.practices.key() });
}

export function KoalaProjectRenameDialog({
  project,
  onClose,
}: {
  project: KoalaProjectDto;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const refresh = useRefresh();
  const [title, setTitle] = useState(project.title);
  const [pending, setPending] = useState(false);
  const ready = title.trim() && title.trim() !== project.title && !pending;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            void rpc.practices
              .update({ practiceId: project.id, title: title.trim() })
              .then(async () => {
                await refresh();
                onClose();
              })
              .catch(() => toast.error(t`Could not rename the project.`))
              .finally(() => setPending(false));
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Rename project</Trans>
            </DialogTitle>
          </DialogHeader>
          <Input
            aria-label={t`Project name`}
            value={title}
            maxLength={200}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready}>
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «Rinomina» of a chat inside a project, until the chats' own menu takes it (koala-nome-ruolo). */
export function KoalaChatRenameDialog({
  threadId,
  title: initial,
  onClose,
}: {
  threadId: string;
  title: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const refresh = useRefresh();
  const [title, setTitle] = useState(initial);
  const [pending, setPending] = useState(false);
  const ready = title.trim() && title.trim() !== initial && !pending;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            void rpc.koalaChats
              .rename({ threadId, title: title.trim() })
              .then(async () => {
                await refresh();
                onClose();
              })
              .catch(() => toast.error(t`Could not rename the chat.`))
              .finally(() => setPending(false));
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Rename chat</Trans>
            </DialogTitle>
          </DialogHeader>
          <Input
            aria-label={t`Chat name`}
            value={title}
            maxLength={160}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready}>
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «Elimina»: the name written in full, then 30 days in «Eliminati di recente». */
export function KoalaProjectDeleteDialog({
  project,
  onClose,
  onDeleted,
}: {
  project: KoalaProjectDto;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const refresh = useRefresh();
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const ready = sameName(typed, project.title) && !pending;
  const name = project.title;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            void rpc.practices
              .remove({ practiceId: project.id, confirmName: typed })
              .then(async () => {
                await refresh();
                toast.success(t`Project moved to Recently deleted`);
                onDeleted();
              })
              .catch(() => toast.error(t`Could not delete the project.`))
              .finally(() => setPending(false));
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Delete «{name}»?</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                The project stays 30 days in Recently deleted, then it is deleted for good with its
                files. Its chats stay, outside projects. Write the project's name to confirm.
              </Trans>
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label={t`Project name to confirm`}
            placeholder={project.title}
            value={typed}
            autoFocus
            onChange={(event) => setTyped(event.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready}>
              <Trans>Delete</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function useRoleLabel() {
  const { t } = useLingui();
  return (role: string) =>
    role === "consultant" ? t`Consultant` : role === "guest" ? t`Guest` : t`Company person`;
}

/** «Condividi» and «Aggiungi persone o agenti»: who works on the project. */
export function KoalaProjectPeopleDialog({
  project,
  onClose,
}: {
  project: KoalaProjectDto;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const refresh = useRefresh();
  const roleLabel = useRoleLabel();
  const candidates = useQuery(
    queries.practices.candidates.queryOptions({ input: { practiceId: project.id } }),
  );
  const chats = useQuery(queries.koalaChats.list.queryOptions({ input: {} }));
  const teams = useQuery(queries.koalaTeams.list.queryOptions());
  const [pending, setPending] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    setPending(true);
    void work()
      .then(async () => {
        await refresh();
        await candidates.refetch();
      })
      .catch(() => toast.error(t`Could not update the project.`))
      .finally(() => setPending(false));
  };
  const people: KoalaPracticeCandidateDto[] = candidates.data?.people ?? [];
  const assigned = new Set(project.agents.map((agent) => `${agent.kind}:${agent.id}`));
  const agentChoices = (chats.data?.agents ?? []).filter(
    (agent) => agent.canCreate && !assigned.has(`agent:${agent.id}`),
  );
  const teamChoices = (teams.data?.teams ?? []).filter((team) => !assigned.has(`team:${team.id}`));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Who works on {project.title}</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Only the people of the project, the owner and the administrators see it. Each chat
              keeps its own sharing.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        <section className="flex flex-col gap-2" aria-label={t`People`}>
          {project.members.map((member) => (
            <div key={member.userId} className="flex min-h-11 items-center justify-between gap-2">
              <span className="min-w-0 truncate">
                {member.name}{" "}
                <span className="text-muted-foreground">· {roleLabel(member.role)}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t`Remove ${member.name}`}
                disabled={pending}
                onClick={() =>
                  run(() =>
                    rpc.practices.removePerson({ practiceId: project.id, userId: member.userId }),
                  )
                }
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          ))}
          <ChoiceRow
            label={t`Add a person`}
            disabled={pending}
            choices={people.map((person) => ({
              id: person.userId,
              name: `${person.name} · ${roleLabel(person.role)}`,
            }))}
            onChoose={(id) => {
              const person = people.find((row) => row.userId === id);
              if (person)
                run(() =>
                  rpc.practices.addPerson({
                    practiceId: project.id,
                    userId: person.userId,
                    role: person.role,
                  }),
                );
            }}
          />
        </section>
        <section className="flex flex-col gap-2" aria-label={t`Agents and teams`}>
          {project.agents.map((agent) => (
            <div
              key={`${agent.kind}:${agent.id}`}
              className="flex min-h-11 items-center justify-between gap-2"
            >
              <span className="min-w-0 truncate">
                {agent.name}
                {agent.kind === "team" ? (
                  <span className="text-muted-foreground">
                    {" · "}
                    {t({ message: "Team", context: "Koala project tag" })}
                  </span>
                ) : null}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t`Remove ${agent.name}`}
                disabled={pending}
                onClick={() =>
                  run(() =>
                    rpc.practices.removeAgent({
                      practiceId: project.id,
                      ...(agent.kind === "team" ? { teamId: agent.id } : { botId: agent.id }),
                    }),
                  )
                }
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          ))}
          <ChoiceRow
            label={t`Add an agent or a team`}
            disabled={pending}
            choices={[
              ...agentChoices.map((agent) => ({ id: `agent:${agent.id}`, name: agent.name })),
              ...teamChoices.map((team) => ({
                id: `team:${team.id}`,
                name: `${team.name} · ${t({ message: "Team", context: "Koala project tag" })}`,
              })),
            ]}
            onChoose={(key) => {
              const [kind, id] = key.split(":");
              if (id)
                run(() =>
                  rpc.practices.addAgent({
                    practiceId: project.id,
                    ...(kind === "team" ? { teamId: id } : { botId: id }),
                  }),
                );
            }}
          />
        </section>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            <Trans>Done</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChoiceRow({
  label,
  choices,
  disabled,
  onChoose,
}: {
  label: string;
  choices: Array<{ id: string; name: string }>;
  disabled: boolean;
  onChoose: (id: string) => void;
}) {
  const [chosen, setChosen] = useState("");
  if (!choices.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={label}
        className="min-h-11 min-w-0 flex-1 rounded-lg border bg-background px-2 text-body-sm"
        value={chosen}
        onChange={(event) => setChosen(event.target.value)}
      >
        <option value="">{label}</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        disabled={disabled || !chosen}
        onClick={() => {
          onChoose(chosen);
          setChosen("");
        }}
      >
        <Trans>Add</Trans>
      </Button>
    </div>
  );
}

/** «+» next to «Progetti»: name, client and due date, all but the name optional. */
export function KoalaNewProjectDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (practiceId: string) => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const refresh = useRefresh();
  const [title, setTitle] = useState("");
  const [client, setClient] = useState("");
  const [dueDate, setDueDate] = useState("");
  const formId = useId();
  const [pending, setPending] = useState(false);
  const ready = title.trim() && !pending;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            void rpc.practices
              .create({
                title: title.trim(),
                ...(client.trim() ? { clientName: client.trim() } : {}),
                ...(dueDate ? { dueDate } : {}),
              })
              .then(async ({ practice }) => {
                await refresh();
                onCreated(practice.id);
              })
              .catch(() => toast.error(t`Could not create the project.`))
              .finally(() => setPending(false));
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>New project</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                A project is the work place of one goal, with its chats, files and memory.
              </Trans>
            </DialogDescription>
          </DialogHeader>
          <label htmlFor={`${formId}-name`} className="flex flex-col gap-1 text-body-sm">
            <Trans>Name</Trans>
          </label>
          <Input
            id={`${formId}-name`}
            value={title}
            maxLength={200}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
          <label htmlFor={`${formId}-client`} className="text-body-sm">
            <Trans>Client (optional)</Trans>
          </label>
          <Input
            id={`${formId}-client`}
            value={client}
            maxLength={200}
            onChange={(e) => setClient(e.target.value)}
          />
          <label htmlFor={`${formId}-due`} className="text-body-sm">
            <Trans>Due date (optional)</Trans>
          </label>
          <Input
            id={`${formId}-due`}
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready}>
              <Trans>Create project</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
