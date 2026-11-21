import type { KoalaProjectChatDto } from "@rakazo/contracts";
import type { NavigateFunction } from "react-router-dom";
import { useLocation, useMatch } from "react-router-dom";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { PracticeChat } from "../practice-chat/PracticeChat";
import { KoalaProjectNewChat } from "../projects/koala-project-new-chat";
import { KoalaProjectPage } from "../projects/koala-project-page";
import { KoalaProjectsArchive } from "../projects/koala-projects-archive";
import type { KoalaProjectsNav } from "../projects/koala-projects-section";
import { KoalaProjectsSection } from "../projects/koala-projects-section";

/**
 * Koala fork, progetti (21/11/2026): the practices (pratiche) are projects. The sidebar shows the
 * «Progetti» section in place of «Pratiche»; a project opens on its page. The old address of the
 * practices leads to the archived and deleted projects. The accountant's chat of a project with a
 * client stays at `/app/projects/:id/accountant`.
 */
export const KOALA_PRACTICES_PATH = "/app/practices";
export const KOALA_PROJECTS_PATH = "/app/projects";

export function useKoalaPracticesRoute() {
  const { pathname } = useLocation();
  return pathname === KOALA_PRACTICES_PATH || pathname.startsWith(KOALA_PROJECTS_PATH);
}

export function useKoalaProjectsNav(
  navigate: NavigateFunction,
  setMobileSidebarOpen: (value: boolean) => void,
): KoalaProjectsNav {
  const go = (path: string) => {
    setMobileSidebarOpen(false);
    navigate(path);
  };
  return {
    openProject: (id) => go(`${KOALA_PROJECTS_PATH}/${encodeURIComponent(id)}`),
    openNewChat: (id) => go(`${KOALA_PROJECTS_PATH}/${encodeURIComponent(id)}/new`),
    openChat: (chat: KoalaProjectChatDto) =>
      chat.botId ? go(`/app/${chat.botId}?chat=${encodeURIComponent(chat.threadId)}`) : undefined,
    openArchive: () => go(KOALA_PROJECTS_PATH),
    openMemory: () => go("/app/memory"),
    openAccountant: (id) => go(`${KOALA_PROJECTS_PATH}/${encodeURIComponent(id)}/accountant`),
  };
}

export function KoalaPractices({
  card = false,
  navigate,
  setMobileSidebarOpen,
}: {
  card?: boolean;
  navigate: NavigateFunction;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const active = useKoalaPracticesRoute();
  const nav = useKoalaProjectsNav(navigate, setMobileSidebarOpen);
  if (card) return <KoalaProjectsSection nav={nav} />;
  return active ? <ProjectsRoutes nav={nav} navigate={navigate} /> : null;
}

function ProjectsRoutes({ nav, navigate }: { nav: KoalaProjectsNav; navigate: NavigateFunction }) {
  const rpc = useSpaceRpc();
  const page = useMatch(`${KOALA_PROJECTS_PATH}/:practiceId`);
  const newChat = useMatch(`${KOALA_PROJECTS_PATH}/:practiceId/new`);
  const accountant = useMatch(`${KOALA_PROJECTS_PATH}/:practiceId/accountant`);
  const back = () => navigate(-1);
  if (newChat?.params.practiceId)
    return (
      <KoalaProjectNewChat
        practiceId={newChat.params.practiceId}
        onBack={back}
        onOpenChat={(botId, threadId) =>
          navigate(`/app/${botId}?chat=${encodeURIComponent(threadId)}`)
        }
      />
    );
  if (accountant?.params.practiceId)
    return (
      <PracticeChat rpc={rpc} target={{ practiceId: accountant.params.practiceId }} onBack={back} />
    );
  if (page?.params.practiceId)
    return (
      <KoalaProjectPage
        practiceId={page.params.practiceId}
        nav={nav}
        onBack={() => navigate("/app")}
      />
    );
  return <KoalaProjectsArchive onBack={back} onOpen={nav.openProject} />;
}
