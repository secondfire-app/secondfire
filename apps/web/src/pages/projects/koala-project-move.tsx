import { useLingui } from "@lingui/react/macro";
import { toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, FolderInput, FolderMinus } from "lucide-react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import type { KoalaRowAction } from "../shell/sidebar/koala-row-actions";

const ICON = { size: 18, strokeWidth: 1.7, "aria-hidden": true } as const;

/**
 * Koala fork, progetti (21/11/2026), bozze 6 e 10: «Sposta in un progetto» for a chat's menu,
 * with the projects the person may put chats in and, for a chat in a project, «Fuori dai
 * progetti». Shared with the chats of the sidebar (koala-nome-ruolo).
 */
export function useKoalaMoveToProject(threadId: string): KoalaRowAction | undefined {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const list = useQuery(queries.practices.projects.queryOptions({ input: {} }));
  const projects = list.data?.projects ?? [];
  const current = projects.find((project) =>
    project.chats.some((chat) => chat.threadId === threadId),
  );
  const move = (practiceId: string | null, name: string | null) =>
    void rpc.practices
      .moveChat({ threadId, practiceId })
      .then(async () => {
        await client.invalidateQueries({ queryKey: queries.practices.key() });
        toast.success(name ? t`Chat moved to ${name}` : t`Chat moved out of projects`);
      })
      .catch(() => toast.error(t`Could not move the chat.`));
  const targets = projects.filter(
    (project) => project.canManage && project.status === "open" && project.id !== current?.id,
  );
  if (!targets.length && !current) return undefined;
  return {
    id: "move-to-project",
    label: t`Move to a project`,
    icon: <FolderInput {...ICON} />,
    submenu: {
      title: t`Move to`,
      items: [
        ...targets.map((project) => ({
          id: `project:${project.id}`,
          label: project.title,
          icon: <Folder {...ICON} />,
          onSelect: () => move(project.id, project.title),
        })),
        ...(current
          ? [
              {
                id: "out-of-projects",
                label: t`Out of projects`,
                icon: <FolderMinus {...ICON} />,
                onSelect: () => move(null, null),
              },
            ]
          : []),
      ],
    },
  };
}
