import { Trans } from "@lingui/react/macro";
import { InputGroup } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useSpaceRpc } from "../../lib/space-rpc";
import {
  ConsultantCancelInvites,
  ConsultantInvitationLinks,
  ConsultantInviteDialog,
  ConsultantMembers,
} from "./ConsultantSettings";

/** Owns the consultant UI while the original component keeps ordinary member operations. */
export function useConsultants(
  spaceId: string,
  canManage: boolean,
  inviteCollaborator: () => Promise<string | undefined>,
  fallbackLink: string | null,
) {
  const rpc = useSpaceRpc();
  const [open, setOpen] = useState(false);
  const [collaborator, setCollaborator] = useState<string | null>(null);
  const [consultant, setConsultant] = useState<string | null>(null);
  useEffect(() => {
    setOpen(false);
    setCollaborator(null);
    setConsultant(null);
  }, [spaceId]);
  return {
    openInvite: () => setOpen(true),
    clearCollaborator: () => setCollaborator(null),
    members: <ConsultantMembers canManage={canManage} />,
    controls: canManage ? (
      <>
        <ConsultantInviteDialog
          key={spaceId}
          open={open}
          onClose={() => setOpen(false)}
          onCollaborator={async () => {
            const url = await inviteCollaborator();
            if (url) setCollaborator(url);
          }}
          onConsultant={async (email) => {
            const result = await rpc.consultantAdmin.invite({ email });
            setConsultant(result.url);
          }}
        />
        <ConsultantInvitationLinks
          collaborator={fallbackLink ? null : collaborator}
          consultant={consultant}
        />
        <ConsultantCancelInvites />
      </>
    ) : null,
  };
}

/** Keeps the original clipboard fallback while identifying its invitation type. */
export function CollaboratorLink({ children }: { children: ReactNode }) {
  return (
    <div className="consultant-invitation-links text-body-sm">
      <Trans>Collaborator invitation link</Trans>
      <InputGroup>{children}</InputGroup>
    </div>
  );
}
