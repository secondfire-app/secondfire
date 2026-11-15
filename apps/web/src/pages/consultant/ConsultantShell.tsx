import { Trans, useLingui } from "@lingui/react/macro";
import type { ConsultantDocument } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { PageLoading } from "../../components/PageLoading";
import { PageFrame } from "../../components/pages/PageFrame";
import { authClient } from "../../lib/auth";
import { usePageDocument } from "../../lib/pages";
import { QueryUserProvider } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { ConsultantSecurity } from "./ConsultantSecurity";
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
  return (
    <div className="consultant-shell">
      <header className="consultant-header">
        <LogoAvatar size={32} motion={false} />
        {companies.data && companies.data.length > 1 ? (
          <label className="consultant-company-picker">
            <select
              aria-label={t`Company`}
              value={spaceId}
              onChange={(event) => {
                setChosen(event.target.value);
                setDocument(null);
              }}
            >
              {companies.data.map((row) => (
                <option key={row.spaceId} value={row.spaceId}>
                  {row.name}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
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
              <button type="button" onClick={() => setShowProfile(true)}>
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
        <div className="consultant-profile">
          <h1>
            <Trans>Profile</Trans>
          </h1>
          <p>{name}</p>
          <p>{profile.data?.email}</p>
          <p>{profile.data?.firm}</p>
          <p>{profile.data?.profession}</p>
          <ConsultantSecurity />
          <button type="button" onClick={() => setShowProfile(false)}>
            <Trans>Close</Trans>
          </button>
        </div>
      ) : null}
      {companies.isError || documents.isError ? (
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
  const viewer = usePageDocument(page.isError ? undefined : page.data?.code, "background");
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
        <span>
          <Trans>Document</Trans>
        </span>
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
              await refresh();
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
