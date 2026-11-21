import { Trans, useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { KoalaGuideChapter } from "@rakazo/contracts/koala-guide";
import {
  KOALA_GUIDE_CHAPTERS,
  koalaGuideAnchor,
  koalaGuideChapter,
  koalaGuideSearch,
} from "@rakazo/contracts/koala-guide";
import { toast } from "@rakazo/ui-web";
import { ChevronLeft, ChevronRight, Link2, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { KOALA_GUIDE_ROUTE, koalaGuideChapterPath } from "./koala-guide-route";

/**
 * Koala fork, Guida di Koala (21/11/2026): the guide for people, from docs/guida/*.md through
 * @rakazo/contracts/koala-guide (the same text the agents read as the «Koala» skill). Chapters,
 * a search over every chapter and a link to each chapter and each part. The text is Italian.
 */
export default function KoalaGuidePage({
  chapterId,
  navigate,
  onOpenNavigation,
}: {
  chapterId: string | undefined;
  navigate: (path: string) => void;
  onOpenNavigation: () => void;
}) {
  const chapter = koalaGuideChapter(chapterId);
  return (
    <section data-testid="koala-guide-page" className="min-h-0 flex-1 overflow-auto bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-4 pb-10 md:py-8">
        {chapter ? (
          <GuideChapter chapter={chapter} navigate={navigate} />
        ) : (
          <GuideIndex
            missing={Boolean(chapterId)}
            navigate={navigate}
            onOpenNavigation={onOpenNavigation}
          />
        )}
      </div>
    </section>
  );
}

function RoundKey({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-koala-touch
      data-koala-glass="round"
      aria-label={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-full"
    >
      <ChevronLeft size={20} aria-hidden="true" />
    </button>
  );
}

function ComingBadge() {
  return (
    <span className="shrink-0 rounded-full border px-2 py-0.5 text-label text-muted-foreground">
      <Trans>Coming soon</Trans>
    </span>
  );
}

function ChapterCard({ chapter, onOpen }: { chapter: KoalaGuideChapter; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-testid="koala-guide-chapter"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-start hover:bg-accent"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {chapter.title}
            {chapter.status === "in-arrivo" ? <ComingBadge /> : null}
          </span>
          <span className="text-body-sm text-muted-foreground">{chapter.summary}</span>
        </span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

function GuideIndex({
  missing,
  navigate,
  onOpenNavigation,
}: {
  missing: boolean;
  navigate: (path: string) => void;
  onOpenNavigation: () => void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const hits = useMemo(() => koalaGuideSearch(query), [query]);
  const people = KOALA_GUIDE_CHAPTERS.filter((chapter) => chapter.audience === "persone");
  const agents = KOALA_GUIDE_CHAPTERS.filter((chapter) => chapter.audience === "agenti");
  return (
    <>
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="md:hidden">
            <RoundKey label={t`Open navigation`} onClick={onOpenNavigation} />
          </span>
          <h1 className="flex-1 font-medium text-foreground text-heading3">
            <Trans>Guide</Trans>
          </h1>
        </div>
        <p className="text-muted-foreground text-body-sm">
          <Trans>
            How Koala works, for the people who use it and for the agents, who read the same guide.
          </Trans>
        </p>
        {missing ? (
          <p role="alert" className="rounded-xl border border-dashed p-3 text-body-sm">
            <Trans>This chapter is not in the guide. Here are all the chapters.</Trans>
          </p>
        ) : null}
        <label className="flex h-11 items-center gap-2 rounded-full border bg-card px-4 focus-within:ring-2 focus-within:ring-ring">
          <Search size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search the guide`}
            aria-label={t`Search the guide`}
            data-testid="koala-guide-search"
            className="min-w-0 flex-1 bg-transparent text-body outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label={t`Clear the search`}
              onClick={() => setQuery("")}
              className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </label>
      </header>
      {query.trim() ? (
        hits.length ? (
          <ul className="flex flex-col gap-3" aria-label={t`Search results`}>
            {hits.map((hit) => (
              <li key={`${hit.chapter.id}-${hit.section ?? ""}`}>
                <button
                  type="button"
                  data-testid="koala-guide-hit"
                  onClick={() =>
                    navigate(
                      koalaGuideChapterPath(
                        hit.chapter.id,
                        hit.section ? koalaGuideAnchor(hit.section) : undefined,
                      ),
                    )
                  }
                  className="flex w-full flex-col gap-1 rounded-xl border bg-card p-4 text-start hover:bg-accent"
                >
                  <span className="font-medium">
                    {hit.chapter.title}
                    {hit.section ? (
                      <span className="text-muted-foreground"> · {hit.section}</span>
                    ) : null}
                  </span>
                  <span className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {hit.excerpt}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed p-4 text-body-sm text-muted-foreground">
            <Trans>Nothing found. Try another word, such as «chat» or «team».</Trans>
          </p>
        )
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="font-medium">
              <Trans>For people</Trans>
            </h2>
            <ul className="flex flex-col gap-2">
              {people.map((chapter) => (
                <ChapterCard
                  key={chapter.id}
                  chapter={chapter}
                  onOpen={() => navigate(koalaGuideChapterPath(chapter.id))}
                />
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="font-medium">
              <Trans>For agents</Trans>
            </h2>
            <p className="text-body-sm text-muted-foreground">
              <Trans>
                What the agents read about how to work: useful to know what to expect from them.
              </Trans>
            </p>
            <ul className="flex flex-col gap-2">
              {agents.map((chapter) => (
                <ChapterCard
                  key={chapter.id}
                  chapter={chapter}
                  onOpen={() => navigate(koalaGuideChapterPath(chapter.id))}
                />
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

/** The chapter's text, cut at its «##» parts, so each part has an address. */
function parts(body: string) {
  const result: Array<{ heading?: string; text: string }> = [];
  for (const block of body.split(/^## /m)) {
    if (!block.trim()) continue;
    if (!result.length && !body.startsWith("## ")) {
      result.push({ text: block.trim() });
      continue;
    }
    const newline = block.indexOf("\n");
    result.push({
      heading: (newline < 0 ? block : block.slice(0, newline)).trim(),
      text: newline < 0 ? "" : block.slice(newline + 1).trim(),
    });
  }
  return result;
}

function GuideChapter({
  chapter,
  navigate,
}: {
  chapter: KoalaGuideChapter;
  navigate: (path: string) => void;
}) {
  const { t } = useLingui();
  const location = useLocation();
  const sections = useMemo(() => parts(chapter.body), [chapter.body]);
  const index = KOALA_GUIDE_CHAPTERS.indexOf(chapter);
  const previous = KOALA_GUIDE_CHAPTERS[index - 1];
  const next = KOALA_GUIDE_CHAPTERS[index + 1];
  const related = useMemo(() => {
    const titles = new Set(
      [...chapter.body.matchAll(/capitolo «([^»]+)»/g)].map((match) => match[1]),
    );
    return KOALA_GUIDE_CHAPTERS.filter((other) => other !== chapter && titles.has(other.title));
  }, [chapter]);
  useEffect(() => {
    const id = decodeURIComponent(location.hash.replace(/^#/, ""));
    const target = id ? document.getElementById(`guida-${id}`) : null;
    if (target) target.scrollIntoView({ block: "start" });
    else document.querySelector('[data-testid="koala-guide-page"]')?.scrollTo({ top: 0 });
  }, [location.hash, chapter.id]);
  const copyLink = () => {
    const url = new URL(koalaGuideChapterPath(chapter.id), window.location.origin).toString();
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success(t`Link copied.`))
      .catch(() => toast.error(t`Could not copy the link.`));
  };
  return (
    <article data-testid="koala-guide-article" className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <RoundKey label={t`Back to the guide`} onClick={() => navigate(KOALA_GUIDE_ROUTE)} />
        <span className="flex-1 text-body-sm text-muted-foreground">
          {chapter.audience === "agenti" ? <Trans>Guide · for agents</Trans> : <Trans>Guide</Trans>}
        </span>
        <button
          type="button"
          onClick={copyLink}
          className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
        >
          <Link2 size={15} aria-hidden="true" />
          <Trans>Copy link</Trans>
        </button>
      </div>
      <header className="flex flex-col gap-2">
        <h1 className="flex flex-wrap items-center gap-2 font-medium text-foreground text-heading3">
          {chapter.title}
          {chapter.status === "in-arrivo" ? <ComingBadge /> : null}
        </h1>
        <p className="text-muted-foreground">{chapter.summary}</p>
      </header>
      {sections.some((section) => section.heading) ? (
        <nav aria-label={t`Parts of the chapter`} className="flex flex-wrap gap-1.5">
          {sections
            .filter((section) => section.heading)
            .map((section) => (
              <a
                key={section.heading}
                href={`#${koalaGuideAnchor(section.heading!)}`}
                onClick={(event) => {
                  event.preventDefault();
                  navigate(koalaGuideChapterPath(chapter.id, koalaGuideAnchor(section.heading!)));
                }}
                className="rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
              >
                {section.heading}
              </a>
            ))}
        </nav>
      ) : null}
      {sections.map((section) => (
        <section
          key={section.heading ?? "intro"}
          id={section.heading ? `guida-${koalaGuideAnchor(section.heading)}` : undefined}
          className="flex scroll-mt-4 flex-col gap-2"
        >
          {section.heading ? (
            <h2 className="font-semibold text-body-lg">{section.heading}</h2>
          ) : null}
          {section.text ? <ChatMarkdown>{section.text}</ChatMarkdown> : null}
        </section>
      ))}
      {related.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">
            <Trans>Related chapters</Trans>
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {related.map((other) => (
              <button
                key={other.id}
                type="button"
                onClick={() => navigate(koalaGuideChapterPath(other.id))}
                className="rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
              >
                {other.title}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <nav
        aria-label={t`Other chapters`}
        className="flex flex-wrap justify-between gap-2 border-t pt-4"
      >
        {previous ? (
          <button
            type="button"
            onClick={() => navigate(koalaGuideChapterPath(previous.id))}
            className="flex items-center gap-1 rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
          >
            <ChevronLeft size={15} aria-hidden="true" />
            {previous.title}
          </button>
        ) : (
          <span />
        )}
        {next ? (
          <button
            type="button"
            onClick={() => navigate(koalaGuideChapterPath(next.id))}
            className="flex items-center gap-1 rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
          >
            {next.title}
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        ) : null}
      </nav>
    </article>
  );
}
