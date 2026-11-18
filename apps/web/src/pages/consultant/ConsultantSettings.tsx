import { Trans, useLingui } from "@lingui/react/macro";
import { ConsultantEmail } from "@rakazo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { Initial } from "./ConsultantViews";
import "./consultant.css";

export function ConsultantInviteDialog({
  open,
  onClose,
  onCollaborator,
  onConsultant,
  defaultConsultant = false,
}: {
  open: boolean;
  onClose: () => void;
  onCollaborator: () => Promise<unknown>;
  onConsultant: (email: string) => Promise<unknown>;
  defaultConsultant?: boolean;
}) {
  const { t } = useLingui();
  const [selected, setSelected] = useState(defaultConsultant ? "consultant" : "collaborator");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) {
          onClose();
          setSelected(defaultConsultant ? "consultant" : "collaborator");
          setError("");
        }
      }}
    >
      <DialogContent className="sm:max-w-[440px] rounded-[18px] p-6">
        <DialogTitle className="consultant-dialog-title">
          <Trans>Who would you like to invite?</Trans>
        </DialogTitle>
        <div className="consultant-invite-options">
          {!defaultConsultant ? (
            <label className="consultant-invite-option">
              <input
                type="radio"
                name="invitation-kind"
                value="collaborator"
                checked={selected === "collaborator"}
                onChange={() => setSelected("collaborator")}
              />
              <span>
                <strong>
                  <Trans>Collaborator</Trans>
                </strong>
                <small>
                  <Trans>Works with agents and sees the space's chats.</Trans>
                </small>
              </span>
            </label>
          ) : null}
          <label className="consultant-invite-option">
            <input
              type="radio"
              name="invitation-kind"
              value="consultant"
              checked={selected === "consultant"}
              onChange={() => setSelected("consultant")}
            />
            <span>
              <strong>
                <Trans>External consultant</Trans>
              </strong>
              <small>
                <Trans>Only sees documents you share, reads them and leaves comments. Free.</Trans>
              </small>
            </span>
          </label>
        </div>
        {selected === "consultant" ? (
          <>
            <label className="consultant-invite-email">
              <Trans>Consultant email</Trans>
              <input
                type="email"
                autoComplete="email"
                value={email}
                required
                maxLength={254}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <p className="consultant-invite-note">
              <Trans>
                Koala does not send email: send the link to the consultant yourself. The address is
                not verified.
              </Trans>
            </p>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-body-sm">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            disabled={
              pending || (selected === "consultant" && !ConsultantEmail.safeParse(email).success)
            }
            onClick={() => {
              setPending(true);
              setError("");
              void (
                selected === "consultant"
                  ? onConsultant(email.trim().toLowerCase())
                  : onCollaborator()
              )
                .then(() => {
                  onClose();
                  setSelected(defaultConsultant ? "consultant" : "collaborator");
                  setEmail("");
                })
                .catch((error: unknown) =>
                  setError(
                    error instanceof Error ? error.message : t`Could not create the invitation.`,
                  ),
                )
                .finally(() => setPending(false));
            }}
          >
            <Trans>Create invitation link</Trans>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
export function ConsultantMembers({ canManage }: { canManage: boolean }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const client = useQueryClient();
  const consultants = useQuery({
    ...queries.consultantAdmin.list.queryOptions(),
    enabled: canManage,
  });
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<{ consultantId: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canManage) return null;
  return (
    <>
      {consultants.isError ? (
        <p role="alert" className="p-4 text-body-sm">
          <Trans>Could not load consultants.</Trans>
        </p>
      ) : (
        consultants.data?.map((person) => (
          <li className="flex items-center gap-3 px-4 py-3" key={person.consultantId}>
            <Initial name={person.name} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 consultant-member-name">
                {person.name}
                <Badge variant="outline" className="consultant-member-badge">
                  <Trans>External consultant</Trans>
                </Badge>
                <ConsultantUnverifiedBadge />
              </div>
              {person.firm ? (
                <p className="text-caption text-muted-foreground">{person.firm}</p>
              ) : null}
              <p className="consultant-email" title={person.email}>
                {person.email}
              </p>
            </div>
            <span className="consultant-action-text text-muted-foreground">
              {person.documents === 1
                ? t`1 shared document`
                : t`${person.documents} shared documents`}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t`Consultant options`}
                render={<Button variant="ghost" size="icon-sm" />}
              >
                <MoreHorizontal size={16} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => {
                    setError("");
                    setRemoving(person);
                  }}
                >
                  <Trans>Remove</Trans>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))
      )}
      {removing ? (
        <ConfirmDialog
          title={`${t`Remove`} ${removing.name}?`}
          description={t`The consultant immediately loses access to all shared documents.`}
          confirmLabel={t`Remove`}
          busy={busy}
          error={error}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setBusy(true);
            setError("");
            void rpc.consultantAdmin
              .remove({ consultantId: removing.consultantId })
              .then(async () => {
                await consultants.refetch();
                await client.invalidateQueries({ queryKey: queries.consultantShares.key() });
                setRemoving(null);
              })
              .catch(() => setError(t`Could not remove the consultant.`))
              .finally(() => setBusy(false));
          }}
        />
      ) : null}
      {error ? (
        <li role="alert" className="p-4 text-body-sm">
          {error}
        </li>
      ) : null}
    </>
  );
}
export function ConsultantInviteAction({
  canInvite,
  onInvite,
}: {
  canInvite: boolean;
  onInvite: () => void;
}) {
  return canInvite ? (
    <Button className="mt-3" size="sm" onClick={onInvite}>
      <Trans>Invite a consultant</Trans>
    </Button>
  ) : null;
}
export function ConsultantInvitationLinks({
  collaborator,
  consultant,
  consultantEmail,
}: {
  collaborator?: string | null;
  consultant?: string | null;
  consultantEmail?: string;
}) {
  const { t } = useLingui();
  return (
    <div className="consultant-invitation-links">
      {collaborator ? (
        <label>
          <Trans>Collaborator invitation link</Trans>
          <input
            readOnly
            aria-label={t`Collaborator invitation link`}
            value={collaborator}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      ) : null}
      {consultant ? (
        <label>
          <Trans>Consultant invitation link</Trans>
          <span className="consultant-invitation-email">
            {consultantEmail ? (
              <span className="consultant-email" title={consultantEmail}>
                {consultantEmail}
              </span>
            ) : null}
            <ConsultantUnverifiedBadge />
          </span>
          <input
            readOnly
            aria-label={t`Consultant invitation link`}
            value={consultant}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      ) : null}
    </div>
  );
}
export function ConsultantCancelInvites() {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        className="rounded-full max-md:pointer-coarse:min-h-11 max-md:pointer-coarse:px-4"
        onClick={() => {
          setMessage("");
          setConfirming(true);
        }}
      >
        <Trans>Cancel open consultant invitations</Trans>
      </Button>
      {message ? (
        <p role="status" className="px-1 text-body-sm text-muted-foreground">
          {message}
        </p>
      ) : null}
      {confirming ? (
        <ConfirmDialog
          title={<Trans>Cancel the open consultant invitations?</Trans>}
          description={
            <Trans>
              The invitation links already sent stop working. Consultants who have already joined
              keep their access.
            </Trans>
          }
          confirmLabel={<Trans>Cancel invitations</Trans>}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setBusy(true);
            void rpc.consultantAdmin
              .cancelInvites()
              .then(() => setMessage(t`Consultant invitations cancelled`))
              .catch(() => setMessage(t`Could not cancel the invitations.`))
              .finally(() => {
                setBusy(false);
                setConfirming(false);
              });
          }}
        />
      ) : null}
    </div>
  );
}

export function ConsultantUnverifiedBadge() {
  return (
    <Badge variant="outline" className="consultant-member-badge">
      <Trans>Unverified email</Trans>
    </Badge>
  );
}
