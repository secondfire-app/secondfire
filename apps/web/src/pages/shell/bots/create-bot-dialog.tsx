import { Trans, useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance, KoalaRosterLook } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  chooseKoalaAppearance,
  KOALA_ROLE_MAX_LENGTH,
  koalaCreationLook,
  suggestKoalaRoles,
} from "@rakazo/contracts";
import {
  newBotLook,
  newBotLookInput,
  newBotPreviewIdentity,
  ORGANIC_PREVIEW_IDENTITIES,
} from "@rakazo/core";
import {
  BotAvatar,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
} from "@rakazo/ui-web";
import { RefreshCw } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useSave } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { useKoalaSuggestedName } from "../koala-agent-name-field";
import { KoalaSurpriseButton } from "../koala-appearance-picker";
import { KoalaRoleField } from "../koala-role-field";
import { KoalaSheetClose, useKoalaNewAgentKoala } from "../koala-sheet";
import { BotLookPicker } from "./avatar-studio-popover";

export interface CreateBotDialogInput {
  name: string;
  color: string;
  /** Reserve the logo preview's persistent seed through creation and retries. */
  id?: string;
  /** The organic family the preview drew; omitted when a studio shape is picked. */
  avatarFamily?: number;
  /** Koala fork: the look the person chose (rows of the choice); the server keeps it. */
  koalaAppearance?: KoalaAppearance;
  /** Koala fork: the look the dialog only showed; the server keeps it if it is still free. */
  koalaAppearanceProposal?: KoalaAppearance;
  /** Koala fork, nome e ruolo: the role beside the name. */
  koalaRole?: string;
  /** Koala fork, ruolo suggerito: what the agent does, when the person wrote it. */
  description?: string;
}

/** Koala fork, ruolo suggerito: one line on what the agent does is enough to propose a role. */
const KOALA_NEW_AGENT_DUTY_MAX_LENGTH = 200;

/** Mounted only while open; the parent unmounts it from `onCancel` or after `onCreate`. */
export function CreateBotDialog({
  avatarSet,
  roster = [],
  takenNames = [],
  onCancel,
  onCreate,
}: {
  /** Koala fork: the looks already worn in the company, so the proposal is one nobody has. */
  roster?: readonly KoalaRosterLook[];
  /** Koala fork, nome suggerito: the names of the space's agents, which are never proposed. */
  takenNames?: readonly string[];
  /** The account's set: the server gives it to the new bot, so the preview draws it too. */
  avatarSet: BotAvatarSet;
  onCancel: () => void;
  onCreate: (input: CreateBotDialogInput, client: RpcClient) => Promise<void>;
}) {
  const { t } = useLingui();
  const nameRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const [role, setRole] = useState("");
  // Koala fork, ruolo suggerito (22/11/2026): as soon as the person writes what the agent does,
  // the role field proposes roles read from it; the text becomes the agent's description.
  const [duty, setDuty] = useState("");
  const suggestedRoles = useMemo(() => suggestKoalaRoles({ description: duty }), [duty]);
  // Koala fork, nome suggerito: a person's name proposed once a role is chosen or written.
  const { name, setName, another } = useKoalaSuggestedName(takenNames, role);
  const [look, setLook] = useState(newBotLook);
  const identity = newBotPreviewIdentity(avatarSet, look);
  // Koala fork: the dialog proposes a free look; the person can change it or ask for another.
  const [koalaAppearance, setKoalaAppearance] = useState(() =>
    chooseKoalaAppearance(roster, look.color, Math.random),
  );
  const [chosen, setChosen] = useState(false);
  // Creating the bot closes this dialog, so a success keeps it held.
  const save = useSave({ save: onCreate, closesScreen: true });
  const submitting = save.pending;
  const error = save.error ? errorText(save.error, t`Could not create bot`) : null;
  const trimmed = name.trim();
  // Koala: the koala's size in the sheet of the second look.
  const koalaSize = useKoalaNewAgentKoala();

  function create() {
    if (!trimmed || submitting) return;
    save.run({
      name: trimmed,
      ...(role.trim() ? { koalaRole: role.trim() } : {}),
      ...(duty.trim() ? { description: duty.trim() } : {}),
      ...newBotLookInput(avatarSet, look),
      ...koalaCreationLook(koalaAppearance, chosen),
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        initialFocus={roleRef}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        data-testid="create-bot-dialog"
        data-koala-new-agent=""
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <DialogHeader>
            <KoalaSheetClose disabled={submitting} />
            <DialogTitle className="text-center">
              <Trans>New bot</Trans>
            </DialogTitle>
          </DialogHeader>
          <div data-koala-new-agent-koala="" className="flex justify-center py-2">
            <BotAvatar
              color={look.color}
              identity={identity}
              size={koalaSize}
              avatarSet={avatarSet}
              koalaAppearance={koalaAppearance}
              activity="idle"
            />
          </div>
          <div data-koala-new-agent-surprise="" className="flex justify-center">
            <KoalaSurpriseButton
              roster={roster}
              disabled={submitting}
              onPick={(surprise) => {
                setLook((current) => ({ ...current, color: surprise.color }));
                setKoalaAppearance(surprise.koalaAppearance);
                setChosen(false);
              }}
            />
          </div>
          <Textarea
            aria-label={t`What it does`}
            placeholder={t`What it does (optional)`}
            value={duty}
            rows={2}
            maxLength={KOALA_NEW_AGENT_DUTY_MAX_LENGTH}
            disabled={submitting}
            onChange={(event) => setDuty(event.target.value.replace(/[\r\n]+/g, " "))}
            data-koala-new-agent-duty=""
          />
          <KoalaRoleField
            ref={roleRef}
            value={role}
            maxLength={KOALA_ROLE_MAX_LENGTH}
            onChange={setRole}
            disabled={submitting}
            suggested={suggestedRoles}
          />
          <div data-koala-new-agent-name-row="" className="flex items-center gap-2">
            <Input
              ref={nameRef}
              aria-label={t`Name`}
              placeholder={t`Bot name`}
              value={name}
              maxLength={BOT_NAME_MAX_LENGTH}
              onChange={(event) => setName(event.target.value)}
              data-koala-new-agent-name=""
              className="text-center"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={submitting}
              aria-label={t`Suggest another name`}
              title={t`Suggest another name`}
              onClick={another}
              data-koala-new-agent-another-name=""
              className="size-11 shrink-0"
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          </div>
          {error ? (
            <p
              role="alert"
              data-testid="create-bot-error"
              className="text-body-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          <BotLookPicker
            value={look.color}
            identity={identity}
            organicIdentities={ORGANIC_PREVIEW_IDENTITIES}
            avatarSet={avatarSet}
            koalaAppearance={koalaAppearance}
            onAppearanceChange={(appearance) => {
              setKoalaAppearance(appearance);
              setChosen(true);
            }}
            onChange={(color, picked) => {
              setLook((current) => ({ ...current, color, identity: picked ?? current.identity }));
              // A shown look that no longer fits the new color is replaced by one that does.
              if (!chosen)
                setKoalaAppearance((current) =>
                  chooseKoalaAppearance(roster, color, Math.random, current),
                );
            }}
          />
          <DialogFooter data-koala-new-agent-actions="">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onCancel}
              data-koala-new-agent-cancel=""
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!trimmed || submitting} data-koala-new-agent-create="">
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
