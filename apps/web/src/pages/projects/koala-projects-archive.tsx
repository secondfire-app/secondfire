import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaProjectDto } from "@rakazo/contracts";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Folder } from "lucide-react";
import type { ReactNode } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { KoalaChatsArchiveSections } from "../shell/koala-chats-archive";

/** «Eliminati di recente» keeps a project this many days. */
const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left before a deleted project goes for good. */
export function koalaDaysLeft(deletedAt: string, now = new Date()) {
  return Math.max(
    0,
    TRASH_DAYS - Math.floor((now.getTime() - new Date(deletedAt).getTime()) / DAY_MS),
  );
}

/**
 * Koala fork, progetti (21/11/2026): archived projects, to reopen, and «Eliminati di recente», to
 * restore within 30 days. Only the owner and the administrators see deleted projects. With the
 * sidebar's refinement this page is «Archivio»: the person's archived and deleted chats come first.
 */
export function KoalaProjectsArchive({
  onBack,
  onOpen,
}: {
  onBack: () => void;
  onOpen: (practiceId: string) => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const archived = useQuery(queries.practices.projects.queryOptions({ input: { archived: true } }));
  const deleted = useQuery(queries.practices.projects.queryOptions({ input: { deleted: true } }));
  const act = (work: () => Promise<unknown>, done: string) =>
    void work()
      .then(async () => {
        await client.invalidateQueries({ queryKey: queries.practices.key() });
        toast.success(done);
      })
      .catch(() => toast.error(t`Could not update the project.`));
  const row = (project: KoalaProjectDto, action: ReactNode, note?: string) => (
    <li
      key={project.id}
      className="flex min-h-16 items-center gap-3 border-border border-b px-4 last:border-b-0"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
        <Folder size={18} strokeWidth={1.7} aria-hidden="true" />
      </span>
      <button
        type="button"
        className="min-w-0 flex-1 text-left"
        onClick={() => onOpen(project.id)}
        disabled={Boolean(project.deletedAt)}
      >
        <span className="block truncate font-semibold">{project.title}</span>
        <span className="block truncate text-body-sm text-muted-foreground">
          {[project.clientName, note].filter(Boolean).join(", ")}
        </span>
      </button>
      {action}
    </li>
  );
  return (
    <section data-koala-projects-archive="" className="min-h-0 flex-1 overflow-auto bg-muted/50">
      <header className="flex items-center gap-3 px-4 pt-3 pb-2">
        <button
          type="button"
          aria-label={t`Back`}
          onClick={onBack}
          className="grid size-11 place-items-center rounded-full bg-background shadow-sm"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <h1 className="font-semibold text-heading3">
          {t({ message: "Archive", context: "place" })}
        </h1>
      </header>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-12">
        {/* Koala fork, rifinitura della barra: «Archivio» holds the chats too, before projects. */}
        <KoalaChatsArchiveSections />
        <section className="flex flex-col gap-2" aria-label={t`Archived projects`}>
          <h2 className="px-3 text-label text-muted-foreground">
            <Trans>Archived projects</Trans>
          </h2>
          <ul className="overflow-hidden rounded-2xl bg-background">
            {(archived.data?.projects ?? []).map((project) =>
              row(
                project,
                project.canManage ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      act(
                        () =>
                          rpc.practices.setArchived({ practiceId: project.id, archived: false }),
                        t`Project reopened`,
                      )
                    }
                  >
                    <Trans>Reopen</Trans>
                  </Button>
                ) : null,
              ),
            )}
            {archived.data && !archived.data.projects.length ? (
              <li className="px-4 py-4 text-muted-foreground">
                <Trans>No archived projects.</Trans>
              </li>
            ) : null}
          </ul>
        </section>
        {deleted.data?.projects.length ? (
          <section className="flex flex-col gap-2" aria-label={t`Recently deleted projects`}>
            <h2 className="px-3 text-label text-muted-foreground">
              <Trans>Recently deleted projects</Trans>
            </h2>
            <ul className="overflow-hidden rounded-2xl bg-background">
              {deleted.data.projects.map((project) => {
                const days = koalaDaysLeft(project.deletedAt ?? new Date().toISOString());
                return row(
                  project,
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      act(
                        () => rpc.practices.restore({ practiceId: project.id }),
                        t`Project restored`,
                      )
                    }
                  >
                    <Trans>Restore</Trans>
                  </Button>,
                  t`deleted for good in ${days} days`,
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </section>
  );
}
