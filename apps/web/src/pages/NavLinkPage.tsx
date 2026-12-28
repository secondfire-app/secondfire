import { useLingui } from "@lingui/react/macro";
import { navLinkSandbox } from "@secondfire/contracts";
// SECONDFIRE: pages
import {
  isLocalNavLink,
  isPilotPage,
  isWorkspaceNavLink,
  navLinkId,
  renamedPagePath,
} from "@secondfire/secondfire-guide/nav-links";
import { buttonVariants } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
// SECONDFIRE: pages
import { lazy, Suspense } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { WindowChrome } from "../components/WindowChrome";
import { desktopBridge } from "../lib/platform/desktop";
// SECONDFIRE: pages
import { rpc, selectedSpaceId } from "../lib/query/rpc";
// SECONDFIRE: pages
import { watchMemory, watchWorkspace } from "./secondfire-watch";
import { SecondfireConnectedMemory } from "./settings/SecondfireOrganizationMemorySettings"; // SECONDFIRE: memory
import { watchJohnny } from "./shell/chat/watch-johnny";

const PilotPage = lazy(() => import("@secondfire/secondfire-guide/pages"));
const Officina = lazy(() => import("@secondfire/secondfire-guide/officina"));

export function NavLinkPage() {
  const { t } = useLingui();
  const { linkId: segment } = useParams();
  const linkId = segment === undefined ? undefined : navLinkId(segment); // SECONDFIRE: route-alias
  const location = useLocation(); // SECONDFIRE: route-alias
  // SECONDFIRE: pages
  const [params] = useSearchParams();
  // The desktop renderer is not served from the deployment's origin, so the path would miss.
  const desktop = Boolean(desktopBridge());
  // SECONDFIRE: pages
  const local = isLocalNavLink(linkId);
  const me = useQuery({
    // SECONDFIRE: pages
    queryKey: ["me", "nav-links", selectedSpaceId()],
    queryFn: () => rpc.me(),
    // SECONDFIRE: pages
    enabled: !desktop || local,
  });
  const renamed = renamedPagePath(location.pathname); // SECONDFIRE: route-alias
  if (renamed)
    return (
      <Navigate to={{ pathname: renamed, search: location.search, hash: location.hash }} replace />
    );
  // SECONDFIRE: pages
  if (desktop && !local) return <Navigate to="/app" replace />;
  if (me.isPending) return <PageLoading />;
  // An API older than this field omits it, and replies are not parsed through MeSchema.
  const link = me.data?.navLinks?.find((candidate) => candidate.id === linkId);
  if (!link) return <Navigate to="/app" replace />;
  // SECONDFIRE: pages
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
      {/* SECONDFIRE: pages */}
      {link.id === "koala-officina" && me.data ? (
        <Suspense fallback={<PageLoading />}>
          <Officina key={me.data.spaceId} spaceId={me.data.spaceId} watch={watchJohnny} />
        </Suspense>
      ) : link.id === "koala-memoria" && spaceId ? (
        <SecondfireConnectedMemory
          key={spaceId}
          spaceId={spaceId}
          watch={watchMemory}
        /> /* SECONDFIRE: memory */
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
