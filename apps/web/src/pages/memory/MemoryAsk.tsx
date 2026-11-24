import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaMemoryAnswerView, KoalaMemorySourceView } from "@rakazo/contracts";
import { ArrowUp, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";

/**
 * Koala fork, memoria: «Chiedi alla memoria» (23/11/2026). The field of the «Memoria» page: a
 * person writes a normal question and gets the places found, each with who, when and a piece of
 * the text. Where the space turned on the written answer (experimental), a short answer comes
 * above its sources, marked as experimental, or «I found something close» when the sources are
 * about something of the same kind and not about the thing asked. While they type, the field still filters the sheets, as the
 * old «Cerca nei fogli» did. Book and map are untouched.
 */
export type MemoryAskState =
  | { kind: "idle" }
  | { kind: "asking"; question: string }
  | { kind: "answered"; question: string; reply: KoalaMemoryAnswerView }
  | { kind: "failed"; question: string };

/** Where a source opens. A sheet opens inside the page, so it has no address here. */
export function memorySourcePath(link: KoalaMemorySourceView["link"]): string | null {
  if (link.kind === "message") {
    const params = new URLSearchParams({ m: link.messageId });
    if (link.groupId) return `/app/g/${encodeURIComponent(link.groupId)}?${params}`;
    if (!link.botId) return null;
    params.set("chat", link.threadId);
    return `/app/${encodeURIComponent(link.botId)}?${params}`;
  }
  if (link.kind === "practice") return `/app/projects/${encodeURIComponent(link.practiceId)}`;
  if (link.kind === "note") return link.botId ? `/app/${encodeURIComponent(link.botId)}` : null;
  return null;
}

/** Asks the memory, one question at a time; an answer to an older question is dropped. */
export function useMemoryAsk(rpc: RpcClient) {
  const [enabled, setEnabled] = useState(false);
  const [state, setState] = useState<MemoryAskState>({ kind: "idle" });
  const round = useRef(0);
  useEffect(() => {
    let cancelled = false;
    // An installation without the search keeps the old field: no error, no sign.
    const status = (rpc as Partial<RpcClient>).koalaMemory?.status;
    if (!status) return;
    void status()
      .then((result) => {
        if (!cancelled) setEnabled(result.enabled);
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rpc]);
  function ask(text: string) {
    const question = text.trim();
    if (!question) return;
    const mine = ++round.current;
    setState({ kind: "asking", question });
    void rpc.koalaMemory
      .ask({ question })
      .then((reply) => {
        if (round.current === mine) setState({ kind: "answered", question, reply });
      })
      .catch(() => {
        if (round.current === mine) setState({ kind: "failed", question });
      });
  }
  function clear() {
    round.current++;
    setState({ kind: "idle" });
  }
  return { enabled, state, ask, clear };
}

export function MemoryAskField({
  query,
  setQuery,
  asking,
  onAsk,
}: {
  query: string;
  setQuery: (value: string) => void;
  asking: boolean;
  onAsk: (question: string) => void;
}) {
  const { t } = useLingui();
  return (
    // The form is the search field itself (same marks as the old «Cerca nei fogli»): on a phone
    // the page fixes it to the bottom and leaves room for it at the end of the list.
    <form
      className="memory-ask memory-search-field"
      data-koala-memory-ask=""
      data-koala-memory-search=""
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(query);
      }}
    >
      <Search size={16} aria-hidden="true" />
      <input
        className="memory-search"
        placeholder={t`Ask the memory`}
        aria-label={t`Ask the memory`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        enterKeyHint="search"
        maxLength={500}
      />
      <button
        type="submit"
        className="memory-ask-send"
        aria-label={t`Ask`}
        disabled={asking || !query.trim()}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </button>
    </form>
  );
}

function Source({
  source,
  superseded,
  onOpenSheet,
  navigate,
}: {
  source: KoalaMemorySourceView;
  superseded?: boolean;
  onOpenSheet: (path: string) => void;
  navigate?: (path: string) => void;
}) {
  const { t, i18n } = useLingui();
  const deposit = {
    chat: t`Chat`,
    foglio: t`Sheet`,
    appunti: t`Agent notes`,
    pratica: t`Project`,
  }[source.deposit];
  const when = source.when
    ? new Date(source.when).toLocaleDateString(i18n.locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const path = memorySourcePath(source.link);
  const body = (
    <>
      <span className="memory-source-head">
        <span className="memory-source-deposit">{deposit}</span>
        <span className="memory-source-title">{source.title}</span>
        {superseded ? (
          <span className="memory-source-old">
            <Trans>Superseded</Trans>
          </span>
        ) : null}
      </span>
      {source.who || when ? (
        <span className="memory-source-meta">{[source.who, when].filter(Boolean).join(" · ")}</span>
      ) : null}
      <span className="memory-source-snippet">{source.snippet}</span>
    </>
  );
  if (source.link.kind === "sheet") {
    const sheet = source.link.path;
    return (
      <button type="button" className="memory-source" onClick={() => onOpenSheet(sheet)}>
        {body}
      </button>
    );
  }
  if (!path || !navigate) return <div className="memory-source">{body}</div>;
  return (
    <a
      className="memory-source"
      href={path}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(path);
      }}
    >
      {body}
    </a>
  );
}

export function MemoryAnswer({
  state,
  onClose,
  onOpenSheet,
  navigate,
}: {
  state: MemoryAskState;
  onClose: () => void;
  onOpenSheet: (path: string) => void;
  navigate?: (path: string) => void;
}) {
  const { t } = useLingui();
  if (state.kind === "idle") return null;
  const reply = state.kind === "answered" ? state.reply : null;
  return (
    <section className="memory-answer" data-koala-memory-answer="" aria-live="polite">
      <header className="memory-answer-head">
        <p className="memory-answer-question">{state.question}</p>
        <button
          type="button"
          className="memory-answer-close"
          aria-label={t`Close the answer`}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {state.kind === "asking" ? (
        <p className="memory-muted" role="status">
          <Trans>Searching the memory…</Trans>
        </p>
      ) : null}
      {state.kind === "failed" ? (
        <p role="alert">
          <Trans>Could not ask the memory. Try again.</Trans>
        </p>
      ) : null}
      {reply?.kind === "risposta" ? (
        <>
          {reply.notFound ? null : (
            <p className="memory-muted" data-koala-memory-experimental="">
              <Trans>Experimental answer: check the sources</Trans>
            </p>
          )}
          <p className="memory-answer-text">{reply.answer}</p>
        </>
      ) : null}
      {reply?.kind === "vicina" ? (
        <p className="memory-answer-text">
          <Trans>I did not find this. I found something close:</Trans>
        </p>
      ) : null}
      {reply?.kind === "elenco" && reply.sources.length ? (
        <p className="memory-muted">
          <Trans>These are the places found.</Trans>
        </p>
      ) : null}
      {reply?.kind === "elenco" && !reply.sources.length ? (
        <p className="memory-answer-text">
          <Trans>Nothing found in the memory.</Trans>
        </p>
      ) : null}
      {reply?.mode === "parole" ? (
        <p className="memory-muted">
          <Trans>Search by words only: the service that reads the meaning is not answering.</Trans>
        </p>
      ) : null}
      {reply?.sources.length ? (
        <>
          <h3 className="memory-answer-label">
            <Trans>Sources</Trans>
          </h3>
          <ol className="memory-sources">
            {reply.sources.map((source) => (
              <li key={source.key}>
                <Source source={source} onOpenSheet={onOpenSheet} navigate={navigate} />
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {reply?.superseded.length ? (
        <>
          <h3 className="memory-answer-label">
            <Trans>Superseded sources</Trans>
          </h3>
          <ol className="memory-sources">
            {reply.superseded.map((source) => (
              <li key={source.key}>
                <Source source={source} superseded onOpenSheet={onOpenSheet} navigate={navigate} />
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
