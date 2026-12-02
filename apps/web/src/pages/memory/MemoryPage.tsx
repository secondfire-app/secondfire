import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { KoalaMemoryReceiptMarkdown as DocumentMarkdown } from "@rakazo/chat-ui/web";
import type { MemorySheet, MemorySheetDocument } from "@rakazo/contracts";
import { MEMORY_SHEET_MAX_BYTES } from "@rakazo/contracts";
import { memoryWikiLinksAsMarkdown, resolveMemoryLink } from "@rakazo/core";
import { LogoAvatar } from "@rakazo/ui-web";
import { useIsMobile } from "@rakazo/ui-web/hooks/use-mobile";
import { ChevronDown, ChevronLeft, ChevronRight, Pencil, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useKoalaAccessMemoryRefresh } from "../../components/koala-access-live";
import { KoalaUseOrigin } from "../../components/koala-use-origin";
import type { RpcClient } from "../../lib/query/rpc";
import { MemoryAnswer, MemoryAskField, useMemoryAsk } from "./MemoryAsk";
import { MemoryBottomSheet } from "./MemoryBottomSheet";
import { MemoryMap } from "./MemoryMap";
import { memoryNeighbors } from "./memory-graph";
import "./memory.css";
import { useMemoryReceipts } from "./koala-memory-receipt-data";
import type { MemoryReceiptContext } from "./koala-memory-receipt-view";
import { MemoryReceiptHistory, MemoryReceiptLatest } from "./koala-memory-receipt-view";
import { KoalaMemoryReview } from "./koala-memory-review";
import { KoalaSharedKnowledgeView } from "./koala-shared-knowledge";

type Draft = { path: string; content: string; expectedRevision: string | null };

/**
 * How a change of the open sheet reaches the address bar: "push" adds a step the browser's Back
 * can undo, "replace" swaps the current one, "back" closes the sheet the way Back would.
 */
export type MemorySheetStep = "push" | "replace" | "back";

export function MemoryPage({
  rpc,
  onOpenNavigation,
  receiptContext,
  sheetPath,
  onSheetPath,
}: {
  rpc: RpcClient;
  onOpenNavigation: () => void;
  receiptContext?: MemoryReceiptContext;
  /** The open sheet, when the page's address holds it (see koala-memory-route). */
  sheetPath?: string | null;
  /** Given together with `sheetPath`: the address, not this component, remembers the open sheet. */
  onSheetPath?: (path: string | null, step: MemorySheetStep) => void;
}) {
  const { t, i18n } = useLingui();
  const mobile = useIsMobile();
  const [sheets, setSheets] = useState<MemorySheet[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  /** The `reload` round whose list is on screen; null until the first list arrives. */
  const [listedRound, setListedRound] = useState<number | null>(null);
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const selected = onSheetPath ? (sheetPath ?? null) : ownSelected;
  const onSheetPathRef = useRef(onSheetPath);
  onSheetPathRef.current = onSheetPath;
  const setSelected = useCallback((path: string | null, step: MemorySheetStep) => {
    if (onSheetPathRef.current) onSheetPathRef.current(path, step);
    else setOwnSelected(path);
  }, []);
  const [document, setDocument] = useState<MemorySheetDocument | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [view, setView] = useState<"sheets" | "map">("sheets");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MemorySheet[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Koala fork, memoria: «Chiedi alla memoria». Off where the installation has no search.
  const memoryAsk = useMemoryAsk(rpc);
  const mounted = useRef(true);
  const initializedFolders = useRef(false);
  useKoalaAccessMemoryRefresh(rpc, draft?.path, (revoked) => {
    setSheets([]);
    setResults([]);
    setDocument(null);
    if (revoked) {
      setDraft(null);
      setSelected(null, "replace");
    }
    setReload((value) => value + 1);
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const explain = useCallback(
    (error: unknown) => {
      const code = (error as { code?: string })?.code;
      if (code === "MEMORY_BUSY") return t`Someone else is saving this sheet. Try again.`;
      if (code === "CONFLICT")
        return t`The sheet changed. Your edits are still here. Copy them, then reopen the sheet before saving.`;
      if (code === "NOT_FOUND") return t`Memory not found.`;
      if (code === "FORBIDDEN" || code === "UNAUTHORIZED") return t`You cannot access this memory.`;
      if (code === "PAYLOAD_TOO_LARGE")
        return t`Memory is limited to 2,000 sheets and 256 KB per sheet.`;
      if (code === "BAD_REQUEST")
        return t`Use a folder and a .md filename, without hidden names or parent paths.`;
      return t`Could not load or save the sheet. Try again.`;
    },
    [t],
  );
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    void rpc.memorySheets
      .list({})
      .then(({ sheets: next, skipped }) => {
        if (cancelled) return;
        setSkipped(skipped);
        setSheets(next);
        if (!initializedFolders.current) {
          initializedFolders.current = true;
          setClosed(
            new Set(
              next.map((sheet) => sheet.folder).filter((folder) => folder !== next[0]?.folder),
            ),
          );
        }
        setListedRound(reload);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(explain(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, reload, explain]);
  // The open sheet is not in the list on screen. Never true while that list is on its way.
  const selectedGone =
    listedRound === reload && selected !== null && !sheets.some((sheet) => sheet.path === selected);
  useEffect(() => {
    // Only a list that is up to date decides: a sheet just saved is not in the older one yet.
    if (listedRound !== reload || draft) return;
    // useIsMobile settles after the first paint, so the width is read directly: a phone starts
    // with the list, a wide screen always has a sheet beside it.
    const wide = window.innerWidth >= 768;
    const first = sheets[0]?.path ?? null;
    // Only the sheets view needs a default reader; closing a map detail must leave it closed.
    const selectFirst = wide && view === "sheets";
    // Wide and no sheet chosen (Memory entered from the sidebar), or the address names a sheet
    // that is gone (an old link, a deleted sheet): the first sheet on a wide screen, the list on
    // a phone. The address is replaced, so Back does not return to the dead one.
    if (selected ? selectedGone : selectFirst && first)
      setSelected(selectFirst ? first : null, "replace");
  }, [listedRound, reload, draft, sheets, selected, selectedGone, setSelected, view]);
  useEffect(() => {
    let cancelled = false;
    setDocument(null);
    setReadError(null);
    // A sheet known to be gone is not read: the effect above is already leaving it.
    if (selected && !selectedGone)
      void rpc.memorySheets
        .read({ path: selected })
        .then((next) => {
          if (!cancelled) setDocument(next);
        })
        .catch((error) => {
          if (!cancelled) setReadError(explain(error));
        });
    return () => {
      cancelled = true;
    };
  }, [rpc, selected, selectedGone, reload, explain]);
  useEffect(() => {
    let cancelled = false;
    setSearchError(null);
    setResults([]);
    // A question is longer than a name to filter by: the sheets' own search takes 256 characters.
    if (!query.trim() || view === "map" || query.length > 256) return;
    const timer = setTimeout(() => {
      void rpc.memorySheets
        .list({ query })
        .then((next) => {
          if (!cancelled) {
            setResults(next.sheets);
            setSkipped(next.skipped);
          }
        })
        .catch((error) => {
          if (!cancelled) setSearchError(explain(error));
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [rpc, query, explain, view, reload]);
  const listed = query.trim() ? results : sheets;
  const groups = useMemo(
    () =>
      [...new Set(listed.map((sheet) => sheet.folder))]
        .sort()
        .map((folder) => ({ folder, sheets: listed.filter((sheet) => sheet.folder === folder) })),
    [listed],
  );
  const sheetPaths = useMemo(() => new Set(sheets.map((sheet) => sheet.path)), [sheets]);
  const neighbors = useMemo(
    () => (selected ? memoryNeighbors(sheets, selected) : []),
    [sheets, selected],
  );
  const showingMap = view === "map";
  const history = useMemoryReceipts(rpc, showingMap || selectedGone ? null : selected, reload);
  function select(path: string | null) {
    if (draft) return;
    // Opening a sheet from the list is a step Back can undo; moving between sheets is not.
    setSelected(path, path === null ? "back" : selected ? "replace" : "push");
    const folder = sheets.find((sheet) => sheet.path === path)?.folder;
    if (folder !== undefined)
      setClosed((previous) => {
        const next = new Set(previous);
        next.delete(folder);
        return next;
      });
  }
  function edit() {
    if (!document) return;
    setDraft({
      path: document.path,
      content: document.content,
      expectedRevision: document.revision,
    });
    setSaveError(null);
    setView("sheets");
  }
  function create() {
    setDraft({ path: "", content: `# ${t`New sheet`}\n\n`, expectedRevision: null });
    setSaveError(null);
    setView("sheets");
  }
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await rpc.memorySheets.write(draft);
      if (!mounted.current) return;
      setDraft(null);
      setSelected(saved.path, "replace");
      setDocument(saved);
      setReload((value) => value + 1);
    } catch (error) {
      if (mounted.current) setSaveError(explain(error));
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  const tooLarge = draft
    ? new TextEncoder().encode(draft.content).length > MEMORY_SHEET_MAX_BYTES
    : false;
  const count = sheets.length;
  const selectedDocument = document?.path === selected ? document : null;
  const actions = draft ? (
    <>
      <button
        type="button"
        className="memory-button primary"
        disabled={saving || tooLarge || !draft.path.trim()}
        onClick={() => void save()}
      >
        <Trans>Save</Trans>
      </button>
      <button
        type="button"
        className="memory-button"
        disabled={saving}
        onClick={() => {
          setDraft(null);
          setSaveError(null);
        }}
      >
        <Trans>Cancel</Trans>
      </button>
    </>
  ) : (
    <button
      type="button"
      className="memory-button"
      data-koala-memory-edit=""
      disabled={!selectedDocument}
      onClick={edit}
    >
      <Pencil size={14} />
      <Trans>Edit</Trans>
    </button>
  );
  return (
    <section
      className={`memory-page ${selected || draft ? "has-sheet" : ""} ${showingMap ? "showing-map" : ""}`}
      aria-label={t`Memory`}
      data-koala-memory={showingMap ? "map" : selected || draft ? "sheet" : "list"}
    >
      <header className="memory-header" data-koala-memory-head="">
        {mobile && !showingMap && (selected || draft) ? (
          <button
            type="button"
            className="memory-back"
            data-koala-touch
            data-koala-glass="round"
            disabled={Boolean(draft)}
            onClick={() => setSelected(null, "back")}
          >
            {/* Koala: the round «<» key of the other pages' heads; the name stays for screen readers. */}
            <ChevronLeft size={20} />
            <span className="sr-only">
              <Trans>Sheets</Trans>
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="memory-navigation"
            data-koala-touch
            data-koala-glass="round"
            aria-label={t`Open navigation`}
            onClick={onOpenNavigation}
          >
            {/* Koala: on a phone the list of agents is a whole page; this key goes back to it. */}
            <ChevronLeft size={20} />
          </button>
        )}
        <h1 data-koala-memory-title="">
          <Trans>Memory</Trans>
        </h1>
        <fieldset className="memory-tabs" aria-label={t`Memory view`} data-koala-memory-tabs="">
          <button
            type="button"
            aria-pressed={!showingMap}
            disabled={!count || Boolean(draft)}
            onClick={() => setView("sheets")}
          >
            <Trans>Sheets</Trans>
          </button>
          <button
            type="button"
            aria-pressed={showingMap}
            disabled={!count || Boolean(draft)}
            onClick={() => setView("map")}
          >
            <Trans>Map</Trans>
          </button>
        </fieldset>
        {mobile && !showingMap && (selected || draft) ? (
          <div className="memory-mobile-actions">{actions}</div>
        ) : (
          <span className="memory-count">
            <Plural value={count} one="# sheet" other="# sheets" />
          </span>
        )}
        {/* Koala: «Nuovo foglio» sits at the top right of the page, not under the list. */}
        {count && !showingMap && !(mobile && (selected || draft)) ? (
          <button
            type="button"
            className="koala-memory-new"
            data-koala-touch
            data-koala-glass="round"
            aria-label={t`New sheet`}
            disabled={Boolean(draft)}
            onClick={create}
          >
            <Plus size={20} />
          </button>
        ) : null}
      </header>
      {/* Koala: the memory keeper's questions, with their two sources. */}
      <KoalaSharedKnowledgeView rpc={rpc} />
      <KoalaMemoryReview
        rpc={rpc}
        sheetPaths={sheetPaths}
        onOpenSheet={(path) => {
          setView("sheets");
          select(path);
        }}
      />
      {skipped ? (
        <p className="memory-skipped" role="status">
          <Plural
            value={skipped}
            one="# sheet could not be read."
            other="# sheets could not be read."
          />
        </p>
      ) : null}
      {loading ? (
        <div className="memory-empty" role="status">
          <Trans>Loading...</Trans>
        </div>
      ) : loadError ? (
        <div className="memory-empty">
          <p role="alert">{loadError}</p>
          <button
            type="button"
            className="memory-button"
            onClick={() => setReload((value) => value + 1)}
          >
            <Trans>Try again</Trans>
          </button>
        </div>
      ) : !count && !draft ? (
        <div className="memory-empty">
          <div>
            <LogoAvatar size={56} motion={false} />
            <h2>
              <Trans>Memory is still empty</Trans>
            </h2>
            <p>
              <Trans>Your agents will collect what they learn here.</Trans>
              <br />
              <Trans>You can also write the first sheet.</Trans>
            </p>
            <button type="button" className="memory-button primary" onClick={create}>
              <Plus size={16} />
              <Trans>Write the first sheet</Trans>
            </button>
          </div>
        </div>
      ) : (
        <div className="memory-body">
          {showingMap ? (
            <MemoryMap
              mobile={mobile}
              sheets={sheets}
              selected={selected}
              onSelect={select}
              query={query}
              setQuery={setQuery}
            />
          ) : (
            <aside className="memory-tree" aria-label={t`Sheets`}>
              {memoryAsk.enabled ? (
                <>
                  <MemoryAskField
                    query={query}
                    setQuery={setQuery}
                    asking={memoryAsk.state.kind === "asking"}
                    onAsk={memoryAsk.ask}
                  />
                  <MemoryAnswer
                    state={memoryAsk.state}
                    onClose={memoryAsk.clear}
                    onOpenSheet={(path) => select(path)}
                    navigate={receiptContext?.navigate}
                  />
                </>
              ) : (
                <div className="memory-search-field" data-koala-memory-search="">
                  <Search size={16} aria-hidden="true" />
                  <input
                    className="memory-search"
                    placeholder={t`Search sheets`}
                    aria-label={t`Search sheets`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    maxLength={256}
                  />
                </div>
              )}
              {searchError ? <p role="alert">{searchError}</p> : null}
              {query && !listed.length ? (
                <p className="memory-muted">
                  {memoryAsk.enabled ? (
                    memoryAsk.state.kind === "idle" ? (
                      <Trans>No sheet has this name. Press Enter to ask the memory.</Trans>
                    ) : null
                  ) : (
                    <Trans>No sheets found</Trans>
                  )}
                </p>
              ) : null}
              {groups.map((group) => (
                <div key={group.folder} data-koala-memory-group="">
                  <button
                    type="button"
                    className="memory-folder"
                    data-koala-memory-folder=""
                    aria-expanded={!closed.has(group.folder) || Boolean(query)}
                    onClick={() =>
                      setClosed((previous) => {
                        const next = new Set(previous);
                        if (next.has(group.folder)) next.delete(group.folder);
                        else next.add(group.folder);
                        return next;
                      })
                    }
                  >
                    {closed.has(group.folder) && !query ? (
                      <ChevronRight size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                    <Dot color={group.sheets[0]!.color} />
                    <span>{group.sheets[0]!.agentName || t`Unfiled`}</span>
                    <small>{group.sheets.length}</small>
                  </button>
                  {!closed.has(group.folder) || query
                    ? group.sheets.map((sheet) => (
                        <button
                          type="button"
                          key={sheet.path}
                          className="memory-tree-sheet"
                          data-koala-memory-sheet=""
                          aria-current={selected === sheet.path ? "page" : undefined}
                          disabled={Boolean(draft)}
                          onClick={() => select(sheet.path)}
                          title={sheet.title}
                        >
                          <span data-koala-memory-sheet-title="">{sheet.title}</span>
                          <KoalaUseOrigin origin={sheet.useOrigin} />
                        </button>
                      ))
                    : null}
                </div>
              ))}
              <button
                type="button"
                className="memory-new"
                disabled={Boolean(draft)}
                onClick={create}
              >
                <Plus size={14} />
                <Trans>New sheet</Trans>
              </button>
            </aside>
          )}
          {draft ? (
            <article className="memory-reader">
              <div className="memory-reader-inner">
                <div className="memory-title-row" data-koala-memory-title-row="">
                  <h2>
                    {draft.expectedRevision === null ? t`New sheet` : selectedDocument?.title}
                  </h2>
                  <div className="memory-desktop-actions" data-koala-memory-actions="">
                    {actions}
                  </div>
                </div>
                {draft.expectedRevision === null ? (
                  <label className="memory-path">
                    <Trans>Folder and sheet filename</Trans>
                    <input
                      name="memory-path"
                      value={draft.path}
                      placeholder={t`agent/new-sheet.md`}
                      maxLength={1024}
                      onChange={(event) => setDraft({ ...draft, path: event.target.value })}
                    />
                  </label>
                ) : null}
                <textarea
                  className="memory-editor"
                  aria-label={t`Sheet text`}
                  value={draft.content}
                  disabled={saving}
                  onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                  spellCheck
                />
                {saveError || tooLarge ? (
                  <p role="alert">{saveError ?? t`A sheet cannot exceed 256 KB.`}</p>
                ) : null}
              </div>
            </article>
          ) : selected && showingMap && mobile ? (
            <MemoryBottomSheet
              document={selectedDocument}
              error={readError}
              count={neighbors.length}
              onClose={() => select(null)}
              onOpen={() => setView("sheets")}
            />
          ) : selected ? (
            <>
              <article
                className={showingMap ? "memory-detail" : "memory-reader"}
                aria-label={t`Selected sheet`}
              >
                <div className="memory-reader-inner">
                  {showingMap ? (
                    <button
                      type="button"
                      className="memory-close"
                      aria-label={t`Close`}
                      onClick={() => select(null)}
                    >
                      <X size={18} />
                    </button>
                  ) : null}
                  {readError ? (
                    <p role="alert">{readError}</p>
                  ) : !selectedDocument ? (
                    <p role="status">
                      <Trans>Loading...</Trans>
                    </p>
                  ) : (
                    <>
                      <div className="memory-breadcrumb">
                        <Dot color={selectedDocument.color} />
                        {selectedDocument.agentName || t`Unfiled`}
                      </div>
                      <div className="memory-title-row" data-koala-memory-title-row="">
                        <h2>{selectedDocument.title}</h2>
                        <KoalaUseOrigin origin={selectedDocument.useOrigin} />
                        {!showingMap ? (
                          <div className="memory-desktop-actions" data-koala-memory-actions="">
                            {actions}
                          </div>
                        ) : null}
                      </div>
                      {selectedDocument.description ? (
                        <p className="memory-description">{selectedDocument.description}</p>
                      ) : null}
                      <div className="memory-origin" data-koala-memory-origin="">
                        {selectedDocument.saidBy ? (
                          <div>
                            <small>
                              <Trans>Said by</Trans>
                            </small>
                            {selectedDocument.saidBy}
                          </div>
                        ) : null}
                        {selectedDocument.saidAt ? (
                          <div>
                            <small>
                              <Trans>When</Trans>
                            </small>
                            {/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(selectedDocument.saidAt) &&
                            !Number.isNaN(Date.parse(selectedDocument.saidAt))
                              ? new Intl.DateTimeFormat(i18n.locale, {
                                  dateStyle: "long",
                                  timeZone: "UTC",
                                }).format(new Date(selectedDocument.saidAt))
                              : selectedDocument.saidAt}
                          </div>
                        ) : null}
                        <div>
                          <small>
                            <Trans>Written by</Trans>
                          </small>
                          {selectedDocument.agentName || t`Unfiled`}
                        </div>
                        {!showingMap ? <MemoryReceiptLatest receipts={history.receipts} /> : null}
                      </div>
                      <div
                        className={`memory-text ${showingMap ? "preview" : ""}`}
                        data-koala-memory-text=""
                      >
                        <DocumentMarkdown
                          renderLink={(href, children) => {
                            const path = href
                              ? resolveMemoryLink(selectedDocument.path, href)
                              : null;
                            if (path && sheets.some((sheet) => sheet.path === path))
                              return (
                                // biome-ignore lint/a11y/useSemanticElements: Native buttons are atomic inline boxes; this keyboard-accessible control must wrap within the sentence.
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="memory-inline-link"
                                  onClick={() => select(path)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      select(path);
                                    }
                                  }}
                                >
                                  {children}
                                </span>
                              );
                            return href && /^https?:\/\//i.test(href) ? (
                              <a href={href} target="_blank" rel="noopener noreferrer">
                                {children}
                              </a>
                            ) : (
                              <span>{children}</span>
                            );
                          }}
                        >
                          {/* Koala: wiki links open the sheet they name, like Markdown links. */}
                          {memoryWikiLinksAsMarkdown(
                            selectedDocument.path,
                            selectedDocument.body,
                            sheetPaths,
                          )}
                        </DocumentMarkdown>
                      </div>
                      {!showingMap && history.loaded ? (
                        <MemoryReceiptHistory
                          key={selectedDocument.path}
                          receipts={history.receipts}
                          error={history.error}
                          retry={history.retry}
                          context={receiptContext ? { ...receiptContext, rpc } : undefined}
                        />
                      ) : null}
                      {showingMap || mobile ? (
                        <RelatedSheets sheets={neighbors} onSelect={select} />
                      ) : null}
                    </>
                  )}
                </div>
                {showingMap ? (
                  <div className="memory-detail-actions">
                    <button
                      type="button"
                      className="memory-button primary"
                      onClick={() => setView("sheets")}
                    >
                      <Trans>Open sheet</Trans>
                    </button>
                    {actions}
                  </div>
                ) : null}
              </article>
              {!showingMap && !mobile ? (
                <aside className="memory-related">
                  <RelatedSheets sheets={neighbors} onSelect={select} />
                  {neighbors.length && selectedDocument ? (
                    <div className="memory-mini">
                      <svg viewBox="0 0 250 150" role="img" aria-label={t`Linked sheets`}>
                        {neighbors.slice(0, 12).map((sheet, index, visible) => {
                          const angle = (index / visible.length) * Math.PI * 2;
                          const x = 125 + Math.cos(angle) * 94,
                            y = 75 + Math.sin(angle) * 52;
                          return (
                            <g key={sheet.path}>
                              <line
                                x1={125}
                                y1={75}
                                x2={x}
                                y2={y}
                                stroke="var(--memory-graph-line)"
                              />
                              <circle cx={x} cy={y} r={5} fill={sheet.color} />
                            </g>
                          );
                        })}
                        <circle
                          cx={125}
                          cy={75}
                          r={12}
                          fill="none"
                          stroke="var(--memory-ink)"
                          strokeWidth={1.5}
                        />
                        <circle cx={125} cy={75} r={7.5} fill={selectedDocument.color} />
                      </svg>
                      <button type="button" onClick={() => setView("map")}>
                        <Trans>View in map</Trans>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  ) : null}
                </aside>
              ) : null}
            </>
          ) : !showingMap ? (
            <div className="memory-pick">
              <Trans>Choose a sheet to read it.</Trans>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="memory-dot" style={{ background: color }} />;
}
function RelatedSheets({
  sheets,
  onSelect,
}: {
  sheets: MemorySheet[];
  onSelect: (path: string) => void;
}) {
  const { t } = useLingui();
  return (
    <div className="memory-related-list">
      <h3>
        <Trans>Linked sheets</Trans>
        <span>{sheets.length || ""}</span>
      </h3>
      {sheets.length ? (
        sheets.map((sheet) => (
          <button
            type="button"
            className="memory-neighbor"
            key={sheet.path}
            onClick={() => onSelect(sheet.path)}
          >
            <Dot color={sheet.color} />
            <span>
              <b>{sheet.title}</b>
              <small>{sheet.agentName || t`Unfiled`}</small>
            </span>
          </button>
        ))
      ) : (
        <p className="memory-muted">
          <Trans>No linked sheets</Trans>
        </p>
      )}
    </div>
  );
}
