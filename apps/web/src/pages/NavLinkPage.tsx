import { useLingui } from "@lingui/react/macro";
import { navLinkSandbox } from "@rakazo/contracts";
// KOALA: pages
import { followStream } from "@rakazo/core";
import {
  isLocalNavLink,
  isPilotPage,
  isWorkspaceNavLink,
} from "@rakazo/koala-pilot-guide/nav-links";
import { buttonVariants } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
// KOALA: pages
import { lazy, Suspense } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { WindowChrome } from "../components/WindowChrome";
import { desktopBridge } from "../lib/platform/desktop";
// KOALA: pages
import { createSpaceRpc, rpc, selectedSpaceId } from "../lib/query/rpc";
import { KoalaConnectedMemory } from "./settings/KoalaOrganizationMemorySettings"; // KOALA: memory
import { watchJohnny } from "./shell/chat/watch-johnny";

const PilotPage = lazy(() => import("@rakazo/koala-pilot-guide/pages"));
const Officina = lazy(() => import("@rakazo/koala-pilot-guide/officina"));

function watchSpace(kind: "memory" | "koalaWorkspace", spaceId: string, refresh: () => void) {
  // KOALA: memory
  const space = createSpaceRpc(spaceId);
  return followStream(
    (signal) => space.notifications.subscribe(undefined, { signal }),
    (frame) => {
      if (frame.type === kind) refresh();
    },
    refresh,
  );
}

const watchWorkspace = (spaceId: string, refresh: () => void) =>
  watchSpace("koalaWorkspace", spaceId, refresh); // KOALA: memory

const watchMemory = (spaceId: string, refresh: () => void) =>
  watchSpace("memory", spaceId, refresh); // KOALA: memory

export function NavLinkPage() {
  const { t } = useLingui();
  const { linkId } = useParams();
  // KOALA: pages
  const [params] = useSearchParams();
  // The desktop renderer is not served from the deployment's origin, so the path would miss.
  const desktop = Boolean(desktopBridge());
  // KOALA: pages
  const local = isLocalNavLink(linkId);
  const me = useQuery({
    // KOALA: pages
    queryKey: ["me", "nav-links", selectedSpaceId()],
    queryFn: () => rpc.me(),
    // KOALA: pages
    enabled: !desktop || local,
  });
  // KOALA: pages
  if (desktop && !local) return <Navigate to="/app" replace />;
  if (me.isPending) return <PageLoading />;
  // An API older than this field omits it, and replies are not parsed through MeSchema.
  const link = me.data?.navLinks?.find((candidate) => candidate.id === linkId);
  if (!link) return <Navigate to="/app" replace />;
  // KOALA: pages
  const requestedSpace = isWorkspaceNavLink(link.id) ? params.get("spazio") : null;
  const spaceId =
    requestedSpace && requestedSpace.length <= 160 ? requestedSpace : me.data?.spaceId;
  const practiceId = link.id === "koala-chats" ? params.get("pratica") : null;
  // An invite can point outside the account’s selected space. These sessions read on focus.
  const watch = practiceId && spaceId !== me.data?.spaceId ? undefined : watchWorkspace;
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/app"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft />
        </Link>
        <h1 className="flex-1 font-medium">{link.label}</h1>
      </header>
      {/* KOALA: pages */}
      {link.id === "koala-officina" && me.data ? (
        <Suspense fallback={<PageLoading />}>
          <Officina key={me.data.spaceId} spaceId={me.data.spaceId} watch={watchJohnny} />
        </Suspense>
      ) : link.id === "koala-memoria" && spaceId ? (
        <KoalaConnectedMemory
          key={spaceId}
          spaceId={spaceId}
          watch={watchMemory}
        /> /* KOALA: memory */
      ) : isPilotPage(link.id) && spaceId ? (
        <Suspense fallback={<PageLoading />}>
          <PilotPage
            id={link.id}
            key={JSON.stringify([spaceId, link.id, practiceId])}
            spaceId={spaceId}
            practiceId={practiceId}
            watch={watch}
          />
        </Suspense>
      ) : (
        <iframe
          key={link.id}
          title={link.label}
          src={link.path}
          sandbox={navLinkSandbox(link)}
          referrerPolicy="no-referrer"
          className="min-h-0 w-full flex-1 border-0"
        />
      )}
    </div>
  );
}
