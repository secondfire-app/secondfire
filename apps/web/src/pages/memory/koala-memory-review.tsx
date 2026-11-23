import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaKeeperRequestDto,
  KoalaMemoryCleaningDto,
  KoalaMemoryDocumentLabel,
} from "@rakazo/contracts";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";

/** Koala fork, custode della memoria: the sidebar's count listens for answers given here. */
export const KOALA_MEMORY_REVIEW_EVENT = "koala:memory-review";

type Answer = "done" | "kept" | "confirmed";

/**
 * «Da rivedere»: the questions the memory keeper asks a person, each with its two sources. It
 * changes no sheet: «Fatto» says the person fixed it, «Lascia così» keeps it as it is, and for a
 * proposed rule «Conferma» saves it through «Correggi e ricorda».
 *
 * Memoria pulita (23/11/2026): the cleanings are listed here too, «Pulizia: N voci tolte», each
 * with what went and why, and «Riporta indietro» undoes that one cleaning.
 */
export function KoalaMemoryReview({
  rpc,
  onOpenSheet,
  sheetPaths,
}: {
  rpc: RpcClient;
  onOpenSheet: (path: string) => void;
  sheetPaths: ReadonlySet<string>;
}) {
  const { t } = useLingui();
  const keeper = (rpc as Partial<RpcClient>).memoryKeeper;
  const [requests, setRequests] = useState<KoalaKeeperRequestDto[]>([]);
  const [cleanings, setCleanings] = useState<KoalaMemoryCleaningDto[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!keeper) return;
    try {
      setRequests((await keeper.requests()).requests);
    } catch {
      setRequests([]);
    }
    try {
      // An older server has no cleanings to list.
      setCleanings((await keeper.cleanings?.())?.cleanings ?? []);
    } catch {
      setCleanings([]);
    }
  }, [keeper]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!keeper || (!requests.length && !cleanings.length)) return null;
  const bringBack = async (cleaning: KoalaMemoryCleaningDto) => {
    setBusy(cleaning.id);
    setError(null);
    try {
      await keeper.undoCleaning({ id: cleaning.id });
      setCleanings((current) => current.filter((item) => item.id !== cleaning.id));
      window.dispatchEvent(new Event(KOALA_MEMORY_REVIEW_EVENT));
    } catch {
      setError(t`Could not bring the cleaning back. Try again.`);
      await load();
    } finally {
      setBusy(null);
    }
  };
  const answer = async (request: KoalaKeeperRequestDto, value: Answer) => {
    setBusy(request.id);
    setError(null);
    try {
      await keeper.resolve({ id: request.id, answer: value });
      setRequests((current) => current.filter((item) => item.id !== request.id));
      window.dispatchEvent(new Event(KOALA_MEMORY_REVIEW_EVENT));
    } catch {
      setError(t`Could not save the answer. Try again.`);
      await load();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="koala-memory-review" aria-label={t`To review`} data-koala-memory-review="">
      <button
        type="button"
        className="koala-memory-review-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <Trans>To review</Trans>
        <span className="koala-memory-review-count">{requests.length + cleanings.length}</span>
      </button>
      {open ? (
        <ul className="koala-memory-review-list">
          {error ? (
            <li role="alert" className="koala-memory-review-error">
              {error}
            </li>
          ) : null}
          {requests.map((request) => (
            <li key={request.id} className="koala-memory-review-item">
              <p className="koala-memory-review-kind">
                {request.document ? (
                  <Trans>Two notes disagree</Trans>
                ) : (
                  <Kind kind={request.kind} />
                )}
              </p>
              <p className="koala-memory-review-question">{request.question}</p>
              {request.document ? (
                <p className="koala-memory-review-document">
                  <DocumentLabel label={request.document} />
                </p>
              ) : null}
              {[request.first, request.second].map((source, index) =>
                source ? (
                  <div key={`${index}-${source.path}`} className="koala-memory-review-source">
                    {request.document ? null : sheetPaths.has(source.path) ? (
                      <button type="button" onClick={() => onOpenSheet(source.path)}>
                        {source.path}
                      </button>
                    ) : (
                      <span>{source.path}</span>
                    )}
                    {source.quote ? <blockquote>{source.quote}</blockquote> : null}
                  </div>
                ) : null,
              )}
              {request.kind === "rule" && request.proposedRule ? (
                <div className="koala-memory-review-rule">
                  <small>
                    {request.botName ? (
                      <RuleFor name={request.botName} />
                    ) : (
                      <Trans>Proposed rule</Trans>
                    )}
                  </small>
                  <p>{request.proposedRule}</p>
                </div>
              ) : null}
              <div className="koala-memory-review-actions">
                {request.kind === "rule" ? (
                  <button
                    type="button"
                    className="memory-button primary"
                    disabled={busy === request.id}
                    onClick={() => void answer(request, "confirmed")}
                  >
                    <Trans>Confirm</Trans>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="memory-button primary"
                    disabled={busy === request.id}
                    onClick={() => void answer(request, "done")}
                  >
                    <Trans context="Memory keeper review answer">Done</Trans>
                  </button>
                )}
                <button
                  type="button"
                  className="memory-button"
                  disabled={busy === request.id}
                  onClick={() => void answer(request, "kept")}
                >
                  <Trans>Leave as it is</Trans>
                </button>
              </div>
            </li>
          ))}
          {cleanings.map((cleaning) => (
            <li
              key={cleaning.id}
              className="koala-memory-review-item"
              data-koala-memory-cleaning={cleaning.target}
            >
              <p className="koala-memory-review-kind">
                <Plural
                  value={cleaning.removedCount}
                  one="Cleaning: # entry removed"
                  other="Cleaning: # entries removed"
                />
              </p>
              <p className="koala-memory-review-question">
                {cleaning.document ? <DocumentLabel label={cleaning.document} /> : cleaning.path}
              </p>
              {cleaning.original ? (
                <div className="koala-memory-review-source">
                  <small>
                    <Trans>Identical copy of</Trans>
                  </small>
                  {sheetPaths.has(cleaning.original) ? (
                    <button type="button" onClick={() => onOpenSheet(cleaning.original!)}>
                      {cleaning.original}
                    </button>
                  ) : (
                    <span>{cleaning.original}</span>
                  )}
                </div>
              ) : null}
              {cleaning.removed.map((item, index) => (
                <div key={`${index}-${item.text}`} className="koala-memory-review-source">
                  <small>
                    {item.reason === "superseded" ? (
                      <Trans>Replaced by a newer value</Trans>
                    ) : (
                      <Trans context="Memory cleaning reason">Duplicate</Trans>
                    )}
                  </small>
                  <blockquote>{item.text}</blockquote>
                  <small>
                    <Trans>What stays</Trans>
                  </small>
                  <blockquote>{item.kept}</blockquote>
                </div>
              ))}
              <div className="koala-memory-review-actions">
                <button
                  type="button"
                  className="memory-button"
                  disabled={busy === cleaning.id}
                  onClick={() => void bringBack(cleaning)}
                >
                  <Trans>Bring back</Trans>
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Whose notes a memory document is, in words: never its stored path. */
function DocumentLabel({ label }: { label: KoalaMemoryDocumentLabel }) {
  const { botName, chatTitle, name } = label;
  return (
    <>
      {botName ? <NotesOf name={botName} /> : <Trans>Common memory</Trans>}
      {chatTitle ? <ChatOf title={chatTitle} /> : null}
      {name === "MEMORY.md" ? null : ` · ${name}`}
    </>
  );
}

function NotesOf({ name }: { name: string }) {
  return <Trans>Notes of {name}</Trans>;
}

function ChatOf({ title }: { title: string }) {
  return <Trans>, in chat «{title}»</Trans>;
}

function RuleFor({ name }: { name: string }) {
  return <Trans>Proposed rule for {name}</Trans>;
}

function Kind({ kind }: { kind: KoalaKeeperRequestDto["kind"] }) {
  if (kind === "contradiction") return <Trans>Two sheets disagree</Trans>;
  if (kind === "stale") return <Trans>Possibly out of date</Trans>;
  if (kind === "orphan") return <Trans>Sheet without links</Trans>;
  return <Trans>Rule proposed for an agent</Trans>;
}
