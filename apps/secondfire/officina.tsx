import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  OptionSelect,
  Spinner,
  Switch,
  Textarea,
} from "@secondfire/ui-web";
import { useId, useState } from "react";
import type { JohnnyWatch } from "./johnny-client.js";
import { johnnyRequest, useJohnnyRead } from "./johnny-client.js";
import type { JohnnyState, Lesson } from "./johnny-status.js";
import { LessonButtons, ReviewNotice, StatusLine } from "./johnny-status.js";

type Person = { id: string; name: string };
type Table = { id: string; name: string };
type TableRead = Table & {
  acknowledged: boolean;
  messages: { id: string; author: string; body: string }[];
  state: JohnnyState | null;
  reviewEnabled: boolean;
  lessons: Lesson[];
  choices: { botId: string; name: string; modelId: string }[];
};
type Overview = { tables: Table[]; canCreate: boolean; people: Person[]; agents: Person[] };
type Review = {
  enabled: boolean;
  canManage: boolean;
  reviewerConfigured: boolean;
  lastCheck: { status: "running" | "failed" | "done" } | null;
};

const checkLabels = {
  running: "Controllo in corso",
  failed: "Controllo non riuscito",
  done: "Controllo concluso",
};

function useAction() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  return {
    saving,
    error,
    async act(operation: () => Promise<void>) {
      setSaving(true);
      setError(undefined);
      try {
        await operation();
      } catch (error) {
        setError((error as Error).message);
      } finally {
        setSaving(false);
      }
    },
  };
}

function TableView({ spaceId, id, watch }: { spaceId: string; id: string; watch: JohnnyWatch }) {
  const read = useJohnnyRead<TableRead>(spaceId, `johnny/tables/${id}`, watch);
  const [body, setBody] = useState("");
  const [pickedModel, setPickedModel] = useState<string | null>(null);
  const { act, error, saving } = useAction();
  const table = read.data;
  if (read.error)
    return (
      <p role="alert" className="p-4">
        {read.error.message}
      </p>
    );
  if (!table) return <Spinner className="m-4" />;
  const choice = table.choices.find(({ modelId }) => modelId === pickedModel) ?? table.choices[0];
  const send = (ask: boolean) =>
    act(async () => {
      const saved = await johnnyRequest<{ id: string }>(spaceId, `chats/${id}/messages`, "POST", {
        body,
      });
      setBody("");
      if (ask && choice) {
        await johnnyRequest(spaceId, `chats/${id}/answers`, "POST", {
          requestId: crypto.randomUUID(),
          question: body,
          botId: choice.botId,
          modelId: choice.modelId,
          replyTo: saved.id,
        });
      }
      await read.refetch();
    });
  return (
    <section aria-label={table.name} className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <h2 className="text-base font-semibold">{table.name}</h2>
      {table.reviewEnabled && <ReviewNotice />}
      <ol className="flex min-h-24 flex-1 flex-col gap-4 overflow-auto" aria-label="Messaggi">
        {table.messages.map((message) => (
          <li key={message.id} className="grid gap-1 border-b pb-3">
            <span className="text-xs font-medium text-muted-foreground">{message.author}</span>
            <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
          </li>
        ))}
      </ol>
      <StatusLine state={table.state} />
      <LessonButtons
        lessons={table.lessons}
        saving={saving}
        approve={(lesson) =>
          void act(async () => {
            await johnnyRequest(spaceId, `johnny/lessons/${lesson}/approve`, "POST");
            await read.refetch();
          })
        }
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {table.acknowledged ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send(false);
          }}
        >
          <Textarea
            aria-label="Messaggio al tavolo"
            placeholder="Scrivi al tavolo"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={8000}
            required
          />
          <div className="flex flex-wrap justify-end gap-2">
            {choice && (
              <>
                {table.choices.length > 1 && (
                  <OptionSelect
                    aria-label="Modello"
                    value={choice.modelId}
                    options={table.choices.map(({ modelId }) => ({
                      value: modelId,
                      label: modelId,
                    }))}
                    onValueChange={setPickedModel}
                    className="w-auto"
                  />
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving || !body.trim()}
                  onClick={() => void send(true)}
                >
                  Chiedi a {choice.name}
                </Button>
              </>
            )}
            <Button type="submit" disabled={saving || !body.trim()}>
              Invia
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <p className="text-sm">Johnny riceve i messaggi di questo tavolo e risponde qui.</p>
          <Button
            disabled={saving}
            onClick={() =>
              void act(async () => {
                await johnnyRequest(spaceId, `johnny/tables/${id}/ack`, "POST");
                await read.refetch();
              })
            }
          >
            Ho capito
          </Button>
        </div>
      )}
    </section>
  );
}

function ReviewSettings({ spaceId, watch }: { spaceId: string; watch: JohnnyWatch }) {
  const reviewId = useId();
  const read = useJohnnyRead<Review>(spaceId, "johnny/settings", watch);
  const { act, saving, error } = useAction();
  const data = read.data;
  if (!data?.reviewerConfigured) return null;
  return (
    <details className="border-t px-4 py-3 text-sm">
      <summary className="cursor-pointer">Revisione sperimentale</summary>
      <div className="mt-3 grid gap-2">
        <label htmlFor={reviewId} className="flex items-center gap-2">
          <Switch
            id={reviewId}
            checked={data.enabled}
            disabled={saving || !data.canManage}
            onCheckedChange={(enabled) =>
              void act(async () => {
                await johnnyRequest(spaceId, "johnny/settings", "PUT", { enabled });
                await read.refetch();
              })
            }
          />
          Johnny legge le chat seguite per trovare errori
        </label>
        {data.lastCheck && (
          <p role="status" className="text-muted-foreground">
            {checkLabels[data.lastCheck.status]}
          </p>
        )}
        {data.enabled && data.canManage && (
          <Button
            size="sm"
            variant="secondary"
            className="justify-self-start"
            disabled={saving || data.lastCheck?.status === "running"}
            onClick={() =>
              void act(async () => {
                await johnnyRequest(spaceId, "johnny/check", "POST");
                await read.refetch();
              })
            }
          >
            Fai controllare adesso a Johnny
          </Button>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}

export default function Officina({ spaceId, watch }: { spaceId: string; watch: JohnnyWatch }) {
  const fieldId = useId();
  const read = useJohnnyRead<Overview>(spaceId, "johnny/tables", watch);
  const [selected, setSelected] = useState(() =>
    new URLSearchParams(location.search).get("tavolo"),
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [people, setPeople] = useState<string[]>([]);
  const [botId, setBotId] = useState<string | null>(null);
  const { act, error, saving } = useAction();
  const tables = read.data?.tables ?? [];
  const active = selected ? tables.find(({ id }) => id === selected) : tables[0];
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-auto sm:flex-row">
      <aside className="shrink-0 border-b sm:w-60 sm:border-r sm:border-b-0">
        <div className="grid gap-2 p-4">
          {read.data?.canCreate && (
            <Button
              className="justify-self-start"
              variant="secondary"
              onClick={() => setCreating(true)}
            >
              Nuovo tavolo
            </Button>
          )}
          {read.isPending && <Spinner />}
          {read.error && (
            <p role="alert" className="text-sm text-destructive">
              {read.error.message}
            </p>
          )}
          {read.data && !tables.length && (
            <p className="text-sm text-muted-foreground">Nessun tavolo.</p>
          )}
          {tables.map((table) => (
            <Button
              key={table.id}
              variant={active?.id === table.id ? "secondary" : "ghost"}
              aria-current={active?.id === table.id ? "true" : undefined}
              className="justify-start truncate"
              onClick={() => setSelected(table.id)}
            >
              {table.name}
            </Button>
          ))}
        </div>
        <ReviewSettings spaceId={spaceId} watch={watch} />
      </aside>
      {active && <TableView key={active.id} spaceId={spaceId} id={active.id} watch={watch} />}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuovo tavolo</DialogTitle>
            <DialogDescription>Johnny riceve i messaggi e risponde al tavolo.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                const created = await johnnyRequest<Table>(spaceId, "johnny/tables", "POST", {
                  name,
                  people,
                  botId: botId || undefined,
                });
                await read.refetch();
                setSelected(created.id);
                setCreating(false);
                setPeople([]);
                setName("");
                setBotId(null);
              });
            }}
          >
            <label htmlFor={`${fieldId}-name`} className="grid gap-1 text-sm">
              Nome del tavolo
              <Input
                id={`${fieldId}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={160}
                required
              />
            </label>
            {!!read.data?.agents.length && (
              <label htmlFor={`${fieldId}-agent`} className="grid gap-1 text-sm">
                Agente al tavolo
                <OptionSelect
                  id={`${fieldId}-agent`}
                  value={botId ?? ""}
                  onValueChange={setBotId}
                  options={[
                    { value: "", label: "Solo Johnny" },
                    ...read.data.agents.map((agent) => ({ value: agent.id, label: agent.name })),
                  ]}
                />
              </label>
            )}
            {!!read.data?.people.length && (
              <fieldset className="grid max-h-40 gap-2 overflow-auto text-sm">
                <legend>Persone al tavolo</legend>
                {read.data.people.map((person, index) => (
                  <label
                    key={person.id}
                    htmlFor={`${fieldId}-person-${index}`}
                    className="flex items-center gap-2"
                  >
                    <Checkbox
                      id={`${fieldId}-person-${index}`}
                      checked={people.includes(person.id)}
                      onCheckedChange={(checked) =>
                        setPeople(
                          checked
                            ? [...people, person.id]
                            : people.filter((id) => id !== person.id),
                        )
                      }
                    />
                    {person.name}
                  </label>
                ))}
              </fieldset>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={saving || !name.trim()}>
                Crea tavolo
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
