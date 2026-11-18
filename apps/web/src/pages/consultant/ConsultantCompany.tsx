import { Trans, useLingui } from "@lingui/react/macro";
import type { ConsultantPageRecipient } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger, toast, useSidebar } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Check, Share2 } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useMatch, useSearchParams } from "react-router-dom";
import { PAGE_PARAM } from "../../lib/pages/pages";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { ConsultantConversationChoice, useConversationSelection } from "./ConsultantConversations";
import {
  ConsultantInvitationLinks,
  ConsultantInviteAction,
  ConsultantInviteDialog,
  ConsultantUnverifiedBadge,
} from "./ConsultantSettings";
import { CommentsPanel, DocumentList, EmptyDocuments, Initial } from "./ConsultantViews";
import { consultantDocumentRefresh, consultantRefresh } from "./consultant-refresh";

export function useConsultantRoute() {
  return Boolean(useMatch("/app/consultant"));
}
export function ConsultantCompany({
  card = false,
  navigate,
  setMobileSidebarOpen,
}: {
  card?: boolean;
  navigate: NavigateFunction;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const active = useConsultantRoute();
  return card ? (
    <ConsultantCard
      active={active}
      onOpen={() => {
        setMobileSidebarOpen(false);
        navigate("/app/consultant");
      }}
    />
  ) : active ? (
    <CompanyDocuments />
  ) : null;
}
function ConsultantCard({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const { t } = useLingui();
  const { state, isMobile } = useSidebar();
  const summary = useQuery({
    ...useSpaceQueries().consultantShares.summary.queryOptions(),
    ...consultantRefresh,
  });
  if (!summary.data?.consultants || summary.isError) return null;
  const mini = state === "collapsed" && !isMobile;
  const label = t`Consultants`;
  return (
    <button
      data-testid="sidebar-consultant"
      type="button"
      title={mini ? label : undefined}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      className={`mx-2.5 mb-1.5 flex h-11 shrink-0 items-center gap-3.5 rounded-xl px-3.5 consultant-navigation-text font-medium hover:bg-sidebar-accent ${active ? "bg-sidebar-accent" : ""} ${mini ? "justify-center px-0" : ""}`}
    >
      <span className="grid size-8 place-items-center">
        <Briefcase size={18} />
      </span>
      {!mini ? <span className="flex-1 text-left">{label}</span> : null}
      {summary.data.unread ? (
        <span role="img" className="consultant-dot on" aria-label={t`Unread questions`} />
      ) : null}
    </button>
  );
}
function CompanyDocuments() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const list = useQuery({
    ...queries.consultantShares.list.queryOptions(),
    ...consultantRefresh,
  });
  const [, setSearch] = useSearchParams();
  return (
    <section className="min-h-0 flex-1 overflow-auto bg-background">
      <div className="consultant-main">
        <h1>
          <Trans>Consultants</Trans>
        </h1>
        <p className="consultant-count">
          <Trans>Documents you have shared</Trans>
        </p>
        {list.isError ? (
          <p role="alert">{t`Could not load documents.`}</p>
        ) : list.data?.length ? (
          <DocumentList
            rows={list.data}
            company
            onOpen={(row) =>
              setSearch((current) => {
                const next = new URLSearchParams(current);
                next.set(PAGE_PARAM, row.pageId);
                next.set("consultant", row.consultantId);
                return next;
              })
            }
          />
        ) : list.data ? (
          <EmptyDocuments />
        ) : (
          <p>
            <Trans>Loading…</Trans>
          </p>
        )}
      </div>
    </section>
  );
}
export function useConsultantPage(pageId: string, enabled: boolean) {
  const queries = useSpaceQueries();
  const recipients = useQuery({
    ...queries.consultantShares.forPage.queryOptions({ input: { pageId } }),
    enabled,
    ...consultantDocumentRefresh,
    retry: false,
  });
  const shared = recipients.isError
    ? []
    : (recipients.data?.filter((person) => person.shared) ?? []);
  return {
    share: enabled ? <ConsultantShareControl pageId={pageId} /> : null,
    aside:
      enabled && shared.length ? (
        <OwnerConversation key={pageId} pageId={pageId} people={shared} />
      ) : null,
  };
}
function ConsultantShareControl({ pageId }: { pageId: string }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const recipients = useQuery({
    ...queries.consultantShares.forPage.queryOptions({ input: { pageId } }),
    ...consultantRefresh,
  });
  const permissions = useQuery({
    ...queries.consultantShares.summary.queryOptions(),
    ...consultantRefresh,
  });
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);
  const [invitation, setInvitation] = useState<{ url: string; email: string } | null>(null);
  const [open, setOpen] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const shared = recipients.data?.filter((person) => person.shared) ?? [];
  const label =
    shared.length === 1
      ? t`Shared with ${shared[0]!.name}`
      : shared.length > 1
        ? t`Shared with ${shared.length} consultants`
        : t`Share with consultant`;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={label}
          render={
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-[9px] consultant-action-text consultant-share-trigger"
            />
          }
        >
          {shared.length ? (
            <Check size={14} />
          ) : (
            <Share2 size={14} className="consultant-share-mobile-icon" />
          )}
          <span className="consultant-share-label">{label}</span>
        </PopoverTrigger>
        <PopoverContent
          ref={popup}
          tabIndex={-1}
          align="end"
          sideOffset={8}
          className="consultant-share-popover"
          onKeyDownCapture={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <h2>
            <Trans>Share with consultant</Trans>
          </h2>
          {recipients.isError ? (
            <p role="alert">
              <Trans>Could not load consultants.</Trans>
            </p>
          ) : recipients.data?.length ? (
            recipients.data.map((person) => (
              <div className="consultant-person-row" key={person.consultantId}>
                <Initial name={person.name} />
                <div>
                  <div className="consultant-person-name">
                    <span className="consultant-person-label" title={person.name}>
                      {person.name}
                    </span>
                    {person.email ? <ConsultantUnverifiedBadge /> : null}
                  </div>
                  <small>{[person.firm, person.profession].filter(Boolean).join(", ")}</small>
                  {person.email ? (
                    <small className="consultant-email" title={person.email}>
                      {person.email}
                    </small>
                  ) : null}
                </div>
                <Button
                  variant={person.shared ? "outline" : "default"}
                  size="sm"
                  disabled={pending !== null}
                  onClick={() => {
                    // Keep Escape scoped to the popup when its mutation button becomes disabled.
                    popup.current?.focus();
                    setPending(person.consultantId);
                    setError("");
                    void rpc.consultantShares
                      .set({ pageId, consultantId: person.consultantId, shared: !person.shared })
                      .then(async () => {
                        await recipients.refetch();
                        await client.invalidateQueries({
                          queryKey: queries.consultantShares.key(),
                        });
                        toast.success(t`Sharing updated`);
                      })
                      .catch(() => {
                        setError(t`Could not change sharing.`);
                        toast.error(t`Could not change sharing.`);
                      })
                      .finally(() => setPending(null));
                  }}
                >
                  {person.shared ? t`Remove` : t`Share`}
                </Button>
              </div>
            ))
          ) : (
            <>
              <p className="consultant-muted">
                <Trans>You have not invited a consultant yet.</Trans>
              </p>
              <ConsultantInviteAction
                canInvite={permissions.data?.canInvite === true}
                onInvite={() => setInvite(true)}
              />
            </>
          )}
          {error ? <p role="alert">{error}</p> : null}
          {invitation ? (
            <ConsultantInvitationLinks
              consultant={invitation.url}
              consultantEmail={invitation.email}
            />
          ) : null}
          <footer>
            <Trans>
              The consultant can read this document and write comments. They cannot see agents or
              chats.
            </Trans>
            {shared.length > 1 ? (
              <p className="mt-2">
                <Trans>Each consultant sees only their own conversation.</Trans>
              </p>
            ) : null}
          </footer>
        </PopoverContent>
      </Popover>
      <ConsultantInviteDialog
        open={invite}
        onClose={() => setInvite(false)}
        defaultConsultant
        onCollaborator={async () => undefined}
        onConsultant={async (email) => {
          const result = await rpc.consultantAdmin.invite({ email });
          setInvitation({ url: result.url, email });
        }}
      />
    </>
  );
}
function OwnerConversation({
  pageId,
  people,
}: {
  pageId: string;
  people: ConsultantPageRecipient[];
}) {
  const [search] = useSearchParams();
  const [selected, choose] = useConversationSelection(people, search.get("consultant"));
  if (!selected) return null;
  return (
    <div className="consultant-owner-conversation">
      <OwnerComments
        key={selected.consultantId}
        pageId={pageId}
        consultantId={selected.consultantId}
        replyTo={people.length > 1 ? selected.name : undefined}
        choice={
          <ConsultantConversationChoice people={people} selected={selected} onSelect={choose} />
        }
      />
    </div>
  );
}
function OwnerComments({
  pageId,
  consultantId,
  choice,
  replyTo,
}: {
  pageId: string;
  consultantId: string;
  choice: ReactNode;
  replyTo?: string;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const client = useQueryClient();
  const input = { pageId, consultantId };
  const comments = useQuery({
    ...queries.consultantShares.comments.queryOptions({ input }),
    ...consultantDocumentRefresh,
    retry: false,
  });
  useEffect(() => {
    if (!comments.data || comments.isError) return;
    void rpc.consultantShares
      .markRead({ ...input, through: comments.data.through, version: comments.data.version })
      .then(() =>
        Promise.all([
          client.invalidateQueries({ queryKey: queries.consultantShares.summary.key() }),
          client.invalidateQueries({ queryKey: queries.consultantShares.forPage.key() }),
          client.invalidateQueries({ queryKey: queries.consultantShares.list.key() }),
        ]),
      )
      .catch(() => undefined);
  }, [comments.data?.through, comments.isError]);
  return (
    <CommentsPanel
      company
      choice={choice}
      replyTo={replyTo}
      data={comments.isError ? undefined : comments.data}
      error={comments.isError ? t`This conversation is unavailable.` : undefined}
      onSend={async (text) => {
        await rpc.consultantShares.comment({ ...input, text });
        await client.invalidateQueries({ queryKey: queries.consultantShares.key() });
      }}
      onRemove={async (commentId) => {
        await rpc.consultantShares.removeComment({ ...input, commentId });
        await comments.refetch();
      }}
    />
  );
}
