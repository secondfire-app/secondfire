import { Trans, useLingui } from "@lingui/react/macro";
import {
  KOALA_CHECK_MAX_ACTIVE_PER_AGENT,
  KOALA_CHECK_RULE_MAX_CHARS,
  KOALA_CHECK_SITUATION_MAX_CHARS,
} from "@rakazo/contracts";
import { Button, cn, Dialog, DialogContent, DialogTitle, toast } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { errorText } from "../../lib/query/user-error";
import {
  isKoalaCheckLimit,
  koalaCheckSummaryKey,
  refreshKoalaChecks,
  useKoalaCheckSummary,
  useKoalaChecksClient,
} from "./koala-check-data";

/** Koala fork: "Correct and remember", and the same form to edit a saved check. */
export type KoalaCheckDraft =
  | {
      mode: "create";
      botId: string;
      botName: string;
      /** Empty when it is not certain which request the reply answered. */
      situation: string;
      sourceMessageId?: string;
    }
  | {
      mode: "edit";
      botId: string;
      botName: string;
      checkId: string;
      situation: string;
      expectedRule: string;
    };

const fieldClass =
  // off-scale: 16px below sm stops iOS Safari zooming into a focused field, as the product textarea.
  "block max-h-[calc(6lh+20px)] min-h-[68px] w-full resize-none overflow-y-auto rounded-[10px] border border-border bg-transparent px-3 py-2.5 text-body text-foreground [field-sizing:content] outline-none placeholder:text-muted-foreground focus:border-2 focus:border-foreground focus:px-[11px] focus:py-[9px] max-sm:text-[16px]";

export function KoalaCheckDialog({
  draft,
  onClose,
  onOpenChecks,
}: {
  draft: KoalaCheckDraft;
  onClose: () => void;
  onOpenChecks?: (botId: string) => void;
}) {
  const { t } = useLingui();
  const client = useKoalaChecksClient();
  const queryClient = useQueryClient();
  const situationId = useId();
  const ruleId = useId();
  const ruleRef = useRef<HTMLTextAreaElement>(null);
  const situationRef = useRef<HTMLTextAreaElement>(null);
  // An empty situation is the first thing to write; a known one leaves the rule to write.
  const firstField = draft.situation ? ruleRef : situationRef;
  const [situation, setSituation] = useState(draft.situation);
  const [rule, setRule] = useState(draft.mode === "edit" ? draft.expectedRule : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  // Only a new check counts against the cap: one light read when the form opens.
  const count = useKoalaCheckSummary(draft.botId).data?.total ?? 0;
  const atCap = draft.mode === "create" && (full || count >= KOALA_CHECK_MAX_ACTIVE_PER_AGENT);
  const filled = Boolean(situation.trim() && rule.trim());
  const dirty =
    situation !== draft.situation || rule !== (draft.mode === "edit" ? draft.expectedRule : "");
  const name = draft.botName;
  const max = KOALA_CHECK_MAX_ACTIVE_PER_AGENT;

  async function save() {
    if (!filled || atCap || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (draft.mode === "create") {
        const saved = await client.create({
          botId: draft.botId,
          situation: situation.trim(),
          expectedRule: rule.trim(),
          ...(draft.sourceMessageId ? { sourceMessageId: draft.sourceMessageId } : {}),
        });
        toast(t`Saved in the checks of ${name}`, {
          ...(saved.ruleSaved
            ? {}
            : { description: t`The rule did not fit in the memory of ${name}: it is full.` }),
          ...(onOpenChecks
            ? { action: { label: t`Open`, onClick: () => onOpenChecks(draft.botId) } }
            : {}),
        });
      } else {
        await client.update({
          checkId: draft.checkId,
          situation: situation.trim(),
          expectedRule: rule.trim(),
        });
      }
      await refreshKoalaChecks(queryClient, draft.botId);
      onClose();
    } catch (cause) {
      const message = errorText(cause, t`Could not save the check. Try again.`);
      if (draft.mode === "create" && isKoalaCheckLimit(cause)) setFull(true);
      else setError(message);
      void queryClient.invalidateQueries({ queryKey: koalaCheckSummaryKey(draft.botId) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      disablePointerDismissal={dirty || saving}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={firstField}
        data-testid="koala-check-dialog"
        // On a phone it rises from the bottom: with the keyboard up it stays above it.
        data-koala-window-sheet=""
        overlayClassName="bg-black/30"
        className={cn(
          "gap-0 rounded-[18px] border border-border bg-popover p-6 shadow-[0_16px_48px_rgb(0_0_0/0.18)] ring-0 sm:max-w-[520px]",
          "max-sm:top-auto max-sm:bottom-0 max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-none max-sm:rounded-t-[20px] max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(20px,env(safe-area-inset-bottom))]",
        )}
      >
        <span
          aria-hidden="true"
          className="mx-auto mb-4 hidden h-1 w-9 rounded-full bg-foreground/20 max-sm:block"
        />
        <DialogTitle className="text-heading3 font-semibold">
          {draft.mode === "create" ? (
            <Trans>Correct and remember</Trans>
          ) : (
            <Trans>Edit the check</Trans>
          )}
        </DialogTitle>
        {draft.mode === "create" ? (
          <p className="mt-1.5 text-body-sm text-muted-foreground">
            <Trans>Koala saves it as a rule of {name} and as a check to try again.</Trans>
          </p>
        ) : null}
        <label htmlFor={situationId} className="mt-5 text-body-sm font-medium text-foreground">
          <Trans>The situation</Trans>
        </label>
        <textarea
          id={situationId}
          ref={situationRef}
          className={cn(fieldClass, "mt-2")}
          value={situation}
          maxLength={KOALA_CHECK_SITUATION_MAX_CHARS}
          onChange={(event) => setSituation(event.target.value)}
        />
        {draft.mode === "create" ? (
          <p
            data-testid="koala-check-situation-hint"
            className="mt-1.5 text-label text-foreground/50"
          >
            {draft.situation ? (
              <Trans>It is the request {name} answered. You can change it.</Trans>
            ) : (
              <Trans>Write the request {name} answered badly.</Trans>
            )}
          </p>
        ) : null}
        <label htmlFor={ruleId} className="mt-5 text-body-sm font-medium text-foreground">
          <Trans>What it should have done</Trans>
        </label>
        <textarea
          id={ruleId}
          ref={ruleRef}
          className={cn(fieldClass, "mt-2")}
          value={rule}
          maxLength={KOALA_CHECK_RULE_MAX_CHARS}
          placeholder={t`For example: ask me before sending a reminder.`}
          onChange={(event) => setRule(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
          }}
        />
        {atCap ? (
          <p data-testid="koala-check-cap" className="mt-4 text-body-sm text-foreground">
            <Trans>You have reached {max} checks for this agent: delete one.</Trans>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-4 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex justify-end gap-2.5 max-sm:mt-5">
          <Button
            variant="outline"
            className="h-[38px] rounded-[10px] px-4 text-body max-sm:h-[46px] max-sm:flex-1 max-sm:rounded-xl"
            disabled={saving}
            onClick={onClose}
          >
            <Trans>Cancel</Trans>
          </Button>
          <Button
            className="h-[38px] rounded-[10px] px-4 text-body disabled:opacity-35 max-sm:h-[46px] max-sm:flex-1 max-sm:rounded-xl"
            disabled={!filled || atCap || saving}
            onClick={() => void save()}
          >
            <Trans>Save</Trans>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
