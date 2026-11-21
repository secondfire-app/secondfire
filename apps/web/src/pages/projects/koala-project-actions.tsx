import { useLingui } from "@lingui/react/macro";
import type { KoalaProjectDto } from "@rakazo/contracts";
import { toast } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Download,
  Pencil,
  Pin,
  PinOff,
  Share,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { withSpaceHeaders } from "../../lib/query/rpc";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import type { KoalaRowAction } from "../shell/sidebar/koala-row-actions";
import {
  KoalaProjectDeleteDialog,
  KoalaProjectPeopleDialog,
  KoalaProjectRenameDialog,
} from "./koala-project-dialogs";

const ICON = { size: 18, strokeWidth: 1.7, "aria-hidden": true } as const;

/** Saves the project's zip with the browser's own download. */
export async function koalaDownloadProject(project: { id: string }) {
  const response = await fetch(`/api/koala/projects/${encodeURIComponent(project.id)}/export`, {
    credentials: "include",
    headers: withSpaceHeaders(),
  });
  if (!response.ok) throw new Error(`export ${response.status}`);
  const name =
    /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
    "progetto.zip";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Koala fork, progetti (21/11/2026), bozza 5: the actions of a project in three groups — Fissa in
 * alto / Rinomina, Condividi, Esporta / Archivia, Elimina — with the swipes of bozza 7. Who may
 * not do an action does not see it; the database checks again.
 */
export function useKoalaProjectActions(
  project: KoalaProjectDto,
  options: { onDeleted?: () => void } = {},
): {
  groups: KoalaRowAction[][];
  leading?: KoalaRowAction;
  trailing: KoalaRowAction[];
  dialogs: ReactNode;
} {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<"rename" | "people" | "delete" | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: queries.practices.key() });
  const act = (work: () => Promise<unknown>, done?: string) =>
    void work()
      .then(async () => {
        await refresh();
        if (done) toast.success(done);
      })
      .catch(() => toast.error(t`Could not update the project.`));
  const archived = project.status === "archived";

  const pin: KoalaRowAction = {
    id: "pin",
    label: project.pinned ? t`Unpin` : t`Pin to top`,
    icon: project.pinned ? <PinOff {...ICON} /> : <Pin {...ICON} />,
    onSelect: () =>
      act(() => rpc.practices.setPinned({ practiceId: project.id, pinned: !project.pinned })),
  };
  const rename: KoalaRowAction = {
    id: "rename",
    label: t`Rename`,
    icon: <Pencil {...ICON} />,
    onSelect: () => setDialog("rename"),
  };
  const share: KoalaRowAction = {
    id: "share",
    label: t`Share`,
    icon: <Share {...ICON} />,
    onSelect: () => setDialog("people"),
  };
  const exporting: KoalaRowAction = {
    id: "export",
    label: t`Export`,
    icon: <Download {...ICON} />,
    onSelect: () =>
      void koalaDownloadProject(project).catch(() => toast.error(t`Could not export the project.`)),
  };
  const archive: KoalaRowAction = {
    id: "archive",
    label: archived ? t`Reopen` : t`Archive`,
    icon: archived ? <ArchiveRestore {...ICON} /> : <Archive {...ICON} />,
    onSelect: () =>
      act(
        () => rpc.practices.setArchived({ practiceId: project.id, archived: !archived }),
        archived ? t`Project reopened` : t`Project archived`,
      ),
  };
  const remove: KoalaRowAction = {
    id: "delete",
    label: t`Delete`,
    icon: <Trash2 {...ICON} />,
    danger: true,
    onSelect: () => setDialog("delete"),
  };
  const manage = project.canManage;
  const groups = [
    [pin],
    [...(manage ? [rename, share] : []), exporting],
    [...(manage ? [archive] : []), ...(project.canDelete ? [remove] : [])],
  ].filter((group) => group.length);
  const close = () => setDialog(null);
  const dialogs = (
    <>
      {dialog === "rename" ? <KoalaProjectRenameDialog project={project} onClose={close} /> : null}
      {dialog === "people" ? <KoalaProjectPeopleDialog project={project} onClose={close} /> : null}
      {dialog === "delete" ? (
        <KoalaProjectDeleteDialog
          project={project}
          onClose={close}
          onDeleted={() => {
            close();
            options.onDeleted?.();
          }}
        />
      ) : null}
    </>
  );
  return {
    groups,
    leading: pin,
    trailing: [...(manage ? [archive] : []), ...(project.canDelete ? [remove] : [])],
    dialogs,
  };
}
