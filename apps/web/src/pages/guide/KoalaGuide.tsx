import { lazy, Suspense } from "react";
import { useKoalaGuideRoute } from "./koala-guide-route";

// The guide's text loads with the page, not with the app.
const KoalaGuidePage = lazy(() => import("./KoalaGuidePage"));

/** Koala fork, Guida di Koala (21/11/2026): the «Guida» page inside the shell, like «Novità». */
export function KoalaGuide({
  navigate,
  setMobileSidebarOpen,
}: {
  navigate: (path: string) => void;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const { active, chapterId } = useKoalaGuideRoute();
  if (!active) return null;
  return (
    <Suspense fallback={<div className="min-h-0 flex-1 bg-background" />}>
      <KoalaGuidePage
        chapterId={chapterId}
        navigate={navigate}
        onOpenNavigation={() => setMobileSidebarOpen(true)}
      />
    </Suspense>
  );
}
