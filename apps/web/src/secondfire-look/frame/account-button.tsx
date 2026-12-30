import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { authClient } from "../../lib/auth/auth";
import { useWorkspaceApps } from "../../lib/use-lab";
import { ShellSidebarFooter } from "../../pages/shell/sidebar/shell-sidebar";
import { useLookQueries } from "../look-reads";
import { useOpenSpace } from "../open-space";
import { useOpenPanel, useOpenSettings } from "./open-settings";

/**
 * The person's place at the foot of the bar, with the whole account menu of the chats' sidebar:
 * other accounts, connected apps, settings and the way out.
 */
export function AccountButton({ label, content }: { label: string; content: ReactNode }) {
  const queries = useLookQueries();
  const me = useQuery(queries.me.queryOptions()).data;
  const navigate = useNavigate();
  const openSpace = useOpenSpace();
  const openPanel = useOpenPanel();
  const openSettings = useOpenSettings();
  const session = authClient.useSession();
  const workspaceApps = useWorkspaceApps();
  const restricted = me?.webAliasRestricted === true;
  return (
    <ShellSidebarFooter
      trigger={{ className: "look-me", label, content }}
      mini={false}
      logos={[]}
      user={session.data?.user}
      billingEnabled={me?.billingEnabled}
      workspaceApps={workspaceApps}
      navLinks={me?.navLinks ?? []}
      activeSpaceId={me?.spaceId}
      closeMobileSidebar={() => {}}
      navigate={navigate}
      openSettings={openSettings}
      openIntegrations={restricted ? undefined : () => openPanel({ kind: "integrations" })}
      webAliasRestricted={restricted}
      openSkills={restricted ? undefined : () => openPanel({ kind: "skills" })}
      openTemplates={() => openPanel({ kind: "templates" })}
      openSpaceChat={(id, path) => void openSpace(id, path)}
    />
  );
}
