import { Button, Input, Spinner, Switch, Textarea } from "@rakazo/ui-web";
import type { FormEvent } from "react";
import { useId, useState } from "react";

type Settings = { writer: boolean; keeper: boolean };
type Entry = {
  id: string;
  revision: number;
  title: string;
  body: string;
  kind: "sheet" | "rule";
  exceptionOf: string | null;
  state: "active" | "review" | "archived";
  canEdit: boolean;
};
type Source = {
  id: string;
  title: string;
  body: string;
  kind: "chat" | "practice" | "sheet" | "note";
  canWrite?: boolean;
};
export type MemoryPageCopy = {
  approve: string;
  reject: string;
  sensitivityRaised: string;
  tooLarge: string;
  masked: string;
  unreadable: string;
};
export type Memory = {
  organizationMemory?: boolean;
  entries: Entry[];
  settings: Settings;
  canManage: boolean;
};
type RequestMemory = <T>(path: string, method?: string, value?: unknown) => Promise<T>;

const sourceNames = { chat: "Chat", practice: "Pratica", sheet: "Foglio", note: "Appunto" };

export async function memoryRequest<T>(
  spaceId: string,
  path: string,
  method = "GET",
  value?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/koala-pilot/memory${path}`, {
    method,
    signal,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-rakazo-space-id": spaceId },
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => undefined);
    throw new MemoryRequestError(
      error?.message ?? error?.error ?? "Memoria non disponibile.",
      error?.code,
    );
  }
  return response.json();
}

class MemoryRequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

function EditEntry({
  entry,
  kind,
  exceptionOf,
  save,
}: {
  entry?: Entry;
  kind: Entry["kind"];
  exceptionOf?: string;
  save: (path: string, method: string, value: unknown) => Promise<void>;
}) {
  const id = useId();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (entry) {
          void save(`/entries/${entry.id}`, "PUT", { title, body, revision: entry.revision });
        } else {
          void save("/entries", "POST", { title, body, kind, exceptionOf });
        }
      }}
    >
      <label className="grid gap-1" htmlFor={`${id}-title`}>
        Titolo
        <Input
          id={`${id}-title`}
          required
          maxLength={160}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="grid gap-1" htmlFor={`${id}-body`}>
        Testo
        <Textarea
          id={`${id}-body`}
          required
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <Button variant="secondary" className="justify-self-start" type="submit">
        Salva
      </Button>
    </form>
  );
}

export function MemoryPage({
  data,
  pending,
  failure,
  request,
  refresh,
  copy,
}: {
  data?: Memory;
  pending: boolean;
  failure?: string;
  request: RequestMemory;
  refresh: () => Promise<unknown>;
  copy?: MemoryPageCopy;
}) {
  const [question, setQuestion] = useState("");
  const [sources, setSources] = useState<Source[]>();
  const [working, setWorking] = useState(false);
  const [selected, setSelected] = useState<Entry>();
  const [draft, setDraft] = useState<Entry["kind"]>();
  const [exception, setException] = useState<Entry>();
  const [edit, setEdit] = useState(false);
  const [history, setHistory] = useState<Entry[]>();
  const [proposal, setProposal] = useState<Source>();
  const [extract, setExtract] = useState("");
  const [receipt, setReceipt] = useState<string>();
  const [error, setError] = useState<string>();

  async function act(work: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setError(undefined);
    try {
      await work();
    } catch (error) {
      const code = error instanceof MemoryRequestError ? error.code : undefined;
      const translated =
        code === "MEMORY_SENSITIVITY_RAISED"
          ? copy?.sensitivityRaised
          : code === "MEMORY_DOCUMENT_TOO_LARGE"
            ? copy?.tooLarge
            : undefined;
      setError(translated ?? (error instanceof Error ? error.message : "Operazione non riuscita."));
    } finally {
      setWorking(false);
    }
  }
  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSources(undefined);
    void act(async () => {
      setSources(
        (await request<{ sources: Source[] }>("/ask", "POST", { query: question })).sources,
      );
    });
  }
  function save(path: string, method: string, value?: unknown) {
    return act(async () => {
      const result = await request<{ masked?: boolean; readable?: boolean }>(path, method, value);
      if (result?.readable === false) setReceipt(copy?.unreadable);
      else if (result?.masked) setReceipt(copy?.masked);
      setSelected(undefined);
      setEdit(false);
      setDraft(undefined);
      setException(undefined);
      setHistory(undefined);
      await refresh();
    });
  }
  function publish(approved: boolean) {
    if (!proposal) return;
    void act(async () => {
      const { revisionId } = await request<{ revisionId: string | null }>("/writer", "POST", {
        messageId: proposal.id,
        approved,
        title: proposal.title,
        body: extract,
      });
      setReceipt(revisionId ? "Estratto salvato." : "Estratto rifiutato.");
      setSources((current) =>
        current?.map((source) =>
          source.id === proposal.id ? { ...source, canWrite: false } : source,
        ),
      );
      setProposal(undefined);
      await refresh();
    });
  }
  const entry = data?.entries.find(
    (item) =>
      selected &&
      item.id === selected.id &&
      item.state === selected.state &&
      item.revision === selected.revision,
  );
  const active = data?.entries.filter(({ state }) => state === "active") ?? [];
  const review = data?.entries.filter(({ state }) => state === "review") ?? [];
  const archived = data?.entries.filter(({ state }) => state === "archived") ?? [];
  function list(entries: Entry[]) {
    return (
      <ul className="divide-y border-y">
        {entries.map((item) => (
          <li key={`${item.id}:${item.revision}`}>
            <Button
              className="w-full justify-start"
              variant="text"
              onClick={() => {
                setSelected(item);
                setDraft(undefined);
                setEdit(false);
                setException(undefined);
                setHistory(undefined);
              }}
            >
              {item.title}
            </Button>
          </li>
        ))}
      </ul>
    );
  }
  if (pending) return <Spinner className="m-4" aria-label="Caricamento della memoria" />;
  if (!data || failure)
    return (
      <p role="alert" className="m-4">
        {failure ?? "Memoria non disponibile."}
      </p>
    );
  return (
    <main className="mx-auto grid w-full max-w-3xl gap-6 overflow-auto p-4 pb-8 text-body sm:p-8">
      <form className="grid gap-2" onSubmit={ask}>
        <label htmlFor="memory-question" className="font-medium">
          Chiedi alla memoria
        </label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="memory-question"
            className="min-w-40 flex-1"
            required
            maxLength={500}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <Button type="submit" disabled={working || !question.trim()}>
            Cerca
          </Button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {receipt && <p role="status">{receipt}</p>}
      {sources && (
        <section className="grid gap-2">
          <h2 className="font-medium">Fonti</h2>
          {sources.length === 0 && <p>Nessuna fonte trovata.</p>}
          {sources.map((source) => (
            <details key={source.id} className="border-b py-2">
              <summary>
                {source.title}{" "}
                <span className="text-muted-foreground">· {sourceNames[source.kind]}</span>
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{source.body}</p>
              {data.settings.writer && source.canWrite && (
                <Button
                  variant="secondary"
                  className="mt-2"
                  onClick={() => {
                    setProposal(source);
                    setExtract(source.body);
                    setReceipt(undefined);
                  }}
                >
                  Condividi un estratto
                </Button>
              )}
            </details>
          ))}
        </section>
      )}
      {proposal && (
        <section className="grid gap-2" aria-label="Conferma condivisione">
          <label className="grid gap-1" htmlFor="memory-extract">
            Estratto da condividere con lo spazio
            <Textarea
              id="memory-extract"
              value={extract}
              onChange={(event) => setExtract(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={working || !extract.trim()}
              onClick={() => publish(true)}
            >
              Condividi
            </Button>
            <Button variant="ghost" disabled={working} onClick={() => publish(false)}>
              Rifiuta
            </Button>
          </div>
        </section>
      )}
      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Fogli</h2>
          <Button
            variant="secondary"
            onClick={() => {
              setSelected(undefined);
              setDraft("sheet");
            }}
          >
            Nuovo foglio
          </Button>
        </div>
        {active.some((item) => item.kind === "sheet") ? (
          list(active.filter((item) => item.kind === "sheet"))
        ) : (
          <p>Nessun foglio.</p>
        )}
      </section>
      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Regole condivise</h2>
          <Button
            variant="secondary"
            onClick={() => {
              setSelected(undefined);
              setDraft("rule");
            }}
          >
            Nuova regola
          </Button>
        </div>
        {list(active.filter((item) => item.kind === "rule"))}
      </section>
      {draft && <EditEntry key={draft} kind={draft} save={save} />}
      {entry && (
        <section className="grid gap-3 border-t pt-4" key={entry.id}>
          <h2 className="font-medium">
            {entry.title}
            {entry.exceptionOf && " · Eccezione personale"}
          </h2>
          <p className="whitespace-pre-wrap break-words">{entry.body}</p>
          <div className="flex flex-wrap gap-2">
            {entry.canEdit && (!data.organizationMemory || entry.state !== "review") && (
              <Button variant="secondary" onClick={() => setEdit(!edit)}>
                Modifica
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() =>
                void act(async () => {
                  setHistory(
                    history
                      ? undefined
                      : (await request<{ entries: Entry[] }>(`/entries/${entry.id}/history`))
                          .entries,
                  );
                })
              }
            >
              Cronologia
            </Button>
            {!entry.canEdit && entry.kind === "rule" && (
              <Button variant="secondary" onClick={() => setException(entry)}>
                Aggiungi eccezione personale
              </Button>
            )}
          </div>
          {data.organizationMemory && data.canManage && entry.state === "review" && copy && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={working}
                onClick={() =>
                  void save(`/entries/${entry.id}/review`, "POST", {
                    revision: entry.revision,
                    decision: "approve",
                  })
                }
              >
                {copy.approve}
              </Button>
              <Button
                variant="text"
                disabled={working}
                onClick={() =>
                  void save(`/entries/${entry.id}/review`, "POST", {
                    revision: entry.revision,
                    decision: "reject",
                  })
                }
              >
                {copy.reject}
              </Button>
            </div>
          )}
          {edit && <EditEntry entry={selected} kind={entry.kind} save={save} />}
          {exception?.id === entry.id && (
            <EditEntry kind="rule" exceptionOf={entry.id} save={save} />
          )}
          {history?.map((version) => (
            <details key={version.revision} className="border-b py-2">
              <summary>Revisione {version.revision}</summary>
              <p className="whitespace-pre-wrap py-2">{version.body}</p>
              {entry.canEdit && (
                <Button
                  variant="secondary"
                  disabled={working}
                  onClick={() =>
                    void save(`/entries/${entry.id}/restore`, "POST", {
                      revision: entry.revision,
                      restore: version.revision,
                    })
                  }
                >
                  Ripristina
                </Button>
              )}
            </details>
          ))}
          {edit && data.settings.keeper && entry.state === "active" && (
            <Button
              variant="secondary"
              disabled={working}
              className="justify-self-start"
              onClick={() =>
                void save(`/entries/${entry.id}/archive`, "POST", {
                  revision: entry.revision,
                  review: true,
                })
              }
            >
              Segna come superata
            </Button>
          )}
          {edit && entry.state !== "archived" && (
            <Button
              variant="destructive-secondary"
              disabled={working}
              className="justify-self-start"
              onClick={() =>
                void save(`/entries/${entry.id}/archive`, "POST", { revision: entry.revision })
              }
            >
              Archivia
            </Button>
          )}
        </section>
      )}
      {review.length > 0 && (
        <details>
          <summary>Da rivedere</summary>
          {list(review)}
        </details>
      )}
      {archived.length > 0 && (
        <details>
          <summary>Archivio</summary>
          {list(archived)}
        </details>
      )}
      {data.canManage && (
        <details className="border-t pt-4">
          <summary>Impostazioni memoria</summary>
          <div className="grid gap-3 py-3">
            {(
              [
                ["writer", "Scrittore"],
                ["keeper", "Custode"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2" htmlFor={`memory-${key}`}>
                <Switch
                  id={`memory-${key}`}
                  checked={data.settings[key]}
                  disabled={working}
                  onCheckedChange={(checked) =>
                    void save("/settings", "PUT", { ...data.settings, [key]: checked })
                  }
                />
                {label}
              </label>
            ))}
            {data.settings.keeper && (
              <Button
                variant="secondary"
                className="justify-self-start"
                disabled={working}
                onClick={() => void save("/review", "POST")}
              >
                Verifica doppioni
              </Button>
            )}
          </div>
        </details>
      )}
    </main>
  );
}
