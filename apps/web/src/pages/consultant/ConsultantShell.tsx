import { Trans, useLingui } from "@lingui/react/macro";
import type { ConsultantDocument } from "@rakazo/contracts";
import {
  LogoAvatar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { PageLoading } from "../../components/PageLoading";
import { PageFrame } from "../../components/pages/PageFrame";
import { authClient } from "../../lib/auth/auth";
import { usePageDocument } from "../../lib/pages/pages";
import { QueryUserProvider } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import {
  ConsultantPractices,
  useConsultantPracticeChats,
} from "../practice-chat/ConsultantPractices";
import { ConsultantProfile } from "./ConsultantProfile";
import {
  AuthorAvatar,
  CommentsPanel,
  ConsultantTime,
  DocumentList,
  EmptyDocuments,
  Initial,
} from "./ConsultantViews";
import { consultantDocumentRefresh, consultantRefresh } from "./consultant-refresh";

export function ConsultantAccountBoundary({
  user,
  children,
}: {
  user?: { id: string } | null;
  children: ReactNode;
}) {
  return (
    <QueryUserProvider value={user?.id ?? null}>
      <ConsultantGate user={user}>{children}</ConsultantGate>
    </QueryUserProvider>
  );
}

/** Resolve the exclusive identity before mounting any full-account bootstrap or shell. */
export function ConsultantGate({
  user,
  children,
}: {
  user?: { id: string } | null;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const status = useQuery({
    queryKey: ["consultant-status", user?.id],
    queryFn: () => rpc.consultant.status(),
    enabled: Boolean(user),
    staleTime: 0,
    refetchOnReconnect: false,
    retry: false,
  });
  if (!user) return children;
  if (status.isError && status.data === undefined)
    return (
      <div className="consultant-empty" role="alert">
        <p>
          <Trans>Could not verify your account.</Trans>
        </p>
        <button type="button" onClick={() => void status.refetch()}>{t`Try again`}</button>
        <button type="button" onClick={() => void authClient.signOut()}>{t`Sign out`}</button>
      </div>
    );
  if (!status.data) return <PageLoading />;
  return status.data.consultant ? <ConsultantShell userId={user.id} /> : children;
}
export function ConsultantShell({ userId }: { userId: string }) {
  const { t } = useLingui();
  const key = ["consultant", userId];
  const companies = useQuery({
    queryKey: [...key, "companies"],
    queryFn: () => rpc.consultant.companies(),
    ...consultantRefresh,
  });
  const profile = useQuery({
    queryKey: [...key, "profile"],
    queryFn: () => rpc.consultant.profile(),
    ...consultantRefresh,
  });
  const [chosen, setChosen] = useState("");
  const [document, setDocument] = useState<ConsultantDocument | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const company = companies.data?.find((row) => row.spaceId === chosen) ?? companies.data?.[0];
  const spaceId = company?.spaceId ?? "";
  const documents = useQuery({
    queryKey: [...key, spaceId, "documents"],
    queryFn: () => rpc.consultant.documents({ spaceId }),
    enabled: Boolean(spaceId),
    ...consultantRefresh,
  });
  const name = profile.data?.name ?? "";
  const count = documents.data?.length ?? 0;
  // Koala fork, chat di pratica: at the entry, the practices they are invited to, when any.
  const practiceChats = useConsultantPracticeChats(userId);
  const [view, setView] = useState<"practices" | "documents" | null>(null);
  const shown = view ?? (practiceChats.data?.companies.length ? "practices" : "documents");
  return (
    <div className="consultant-shell">
      <header className="consultant-header">
        <LogoAvatar size={32} motion={false} />
        {companies.data && companies.data.length > 1 ? (
          <Select
            value={spaceId}
            onValueChange={(value) => {
              if (!value) return;
              setChosen(value);
              setDocument(null);
            }}
          >
            <SelectTrigger
              aria-label={t`Company`}
              className="consultant-company-picker border-0 shadow-none"
            >
              <SelectValue>{company?.name}</SelectValue>
            </SelectTrigger>
            <SelectContent align="start" alignItemWithTrigger={false}>
              {companies.data.map((row) => (
                <SelectItem key={row.spaceId} value={row.spaceId}>
                  {row.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <strong>{company?.name ?? t`Shared documents`}</strong>
        )}
        <div className="consultant-account">
          <span>{name}</span>
          <details>
            <summary aria-label={t`Account menu`}>
              <Initial name={name} />
            </summary>
            <div className="consultant-account-menu">
              <button
                type="button"
                onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  setShowProfile(true);
                }}
              >
                <Trans>Profile</Trans>
              </button>
              <button
                type="button"
                onClick={() =>
                  void authClient.signOut().then(() => {
                    window.location.href = "/sign-in";
                  })
                }
              >
                <Trans>Sign out</Trans>
              </button>
            </div>
          </details>
        </div>
      </header>
      {showProfile ? (
        <ConsultantProfile data={profile.data} onClose={() => setShowProfile(false)} />
      ) : null}
      <nav className="flex gap-1 border-b px-4 py-1.5" aria-label={t`Sections`}>
        {(
          [
            ["practices", t`Practices`],
            ["documents", t`Shared documents`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={shown === id ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-body-sm ${shown === id ? "bg-muted font-medium" : "text-muted-foreground"}`}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {shown === "practices" ? (
        <ConsultantPractices userId={userId} />
      ) : companies.isError || documents.isError ? (
        <div className="consultant-empty" role="alert">
          <p>
            <Trans>Documents are unavailable. Your access may have been revoked.</Trans>
          </p>
          <button
            type="button"
            onClick={() => {
              setDocument(null);
              void companies.refetch();
              void documents.refetch();
            }}
          >
            <Trans>Try again</Trans>
          </button>
        </div>
      ) : document && company ? (
        <ConsultantOpenDocument
          key={`${spaceId}:${document.pageId}`}
          userId={userId}
          spaceId={spaceId}
          metadata={document}
          onBack={() => {
            setDocument(null);
            void documents.refetch();
          }}
        />
      ) : !companies.data || (spaceId && !documents.data) ? (
        <PageLoading />
      ) : count ? (
        <main className="consultant-main">
          <h1>
            <Trans>Documents</Trans>
          </h1>
          <p className="consultant-count">
            {count === 1 ? t`1 document shared with you` : t`${count} documents shared with you`}
          </p>
          <DocumentList rows={documents.data ?? []} onOpen={setDocument} />
        </main>
      ) : (
        <EmptyDocuments company={company?.name} />
      )}
    </div>
  );
}
function ConsultantOpenDocument({
  userId,
  spaceId,
  metadata,
  onBack,
}: {
  userId: string;
  spaceId: string;
  metadata: ConsultantDocument;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const client = useQueryClient();
  const input = { spaceId, pageId: metadata.pageId };
  const key = ["consultant", userId, spaceId, metadata.pageId];
  const page = useQuery({
    queryKey: [...key, "page"],
    queryFn: () => rpc.consultant.document(input),
    ...consultantDocumentRefresh,
    retry: false,
  });
  const comments = useQuery({
    queryKey: [...key, "comments"],
    queryFn: () => rpc.consultant.comments(input),
    ...consultantDocumentRefresh,
    retry: false,
  });
  const viewer = usePageDocument(
    page.isError || !page.data
      ? undefined
      : {
          code: page.data.code,
          images: {},
          readImage: () => {
            throw new Error("Le immagini separate non sono disponibili per il commercialista.");
          },
        },
    "background",
  );
  const [height, setHeight] = useState(600);
  useEffect(() => {
    if (!comments.data || !page.data || comments.isError || page.isError) return;
    void rpc.consultant
      .markRead({ ...input, through: comments.data.through, version: page.data.version })
      .then(() =>
        client.invalidateQueries({ queryKey: ["consultant", userId, spaceId, "documents"] }),
      )
      .catch(() => undefined);
  }, [comments.data?.through, page.data?.version, comments.isError, page.isError]);
  const unavailable = page.isError || comments.isError;
  async function refresh() {
    await comments.refetch();
  }
  return (
    <>
      <nav className="consultant-back">
        <button type="button" onClick={onBack}>
          <ArrowLeft size={18} />
          <Trans>Documents</Trans>
        </button>
      </nav>
      {unavailable ? (
        <div className="consultant-empty" role="alert">
          <p>
            <Trans>This document is no longer shared with you.</Trans>
          </p>
          <button type="button" onClick={onBack}>
            <Trans>Back to documents</Trans>
          </button>
        </div>
      ) : (
        <div className="consultant-open-layout">
          <main className="consultant-document">
            <h1>{page.data?.title ?? metadata.title}</h1>
            <dl className="consultant-document-meta">
              <div>
                <dt>
                  <Trans>From</Trans>
                </dt>
                <dd>
                  <AuthorAvatar author={metadata.author} size={20} />
                  {metadata.author.name}
                </dd>
              </div>
              <div>
                <dt>
                  <Trans>Updated</Trans>
                </dt>
                <dd>
                  <ConsultantTime value={page.data?.updatedAt ?? metadata.updatedAt} />
                </dd>
              </div>
              <div>
                <dt>
                  <Trans>Shared by</Trans>
                </dt>
                <dd>{metadata.sharedBy}</dd>
              </div>
            </dl>
            <div className="consultant-page-frame" style={{ height }}>
              {viewer.document ? (
                <PageFrame
                  title={page.data?.title ?? metadata.title}
                  document={viewer.document}
                  onHeight={setHeight}
                />
              ) : viewer.failed ? (
                <button type="button" onClick={viewer.retry}>{t`Try again`}</button>
              ) : (
                <PageLoading />
              )}
            </div>
          </main>
          <CommentsPanel
            data={comments.data}
            onSend={async (text) => {
              await rpc.consultant.comment({ ...input, text });
              await Promise.all([
                refresh(),
                client.invalidateQueries({
                  queryKey: ["consultant", userId, spaceId, "documents"],
                }),
              ]);
            }}
            onRemove={async (commentId) => {
              await rpc.consultant.removeComment({ ...input, commentId });
              await refresh();
            }}
          />
        </div>
      )}
    </>
  );
}
