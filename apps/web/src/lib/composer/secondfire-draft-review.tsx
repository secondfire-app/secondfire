import { Trans } from "@lingui/react/macro";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@secondfire/ui-web";
import { useEffect, useState } from "react";
import {
  readComposerDraft,
  readComposerDraftBindings,
  replaceComposerDraft,
} from "./composer-draft";
import {
  draftCopies,
  removeDraftCopy,
  saveDraftCopy,
  subscribeDraftCopies,
} from "./secondfire-draft-copies";

/** Shown only when two windows edited different revisions of this chat's draft. */
export function DraftReview({ threadKey }: { threadKey: string }) {
  const [copies, setCopies] = useState(() => draftCopies(threadKey));
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const refresh = () => setCopies(draftCopies(threadKey));
    const stop = subscribeDraftCopies(threadKey, refresh);
    refresh();
    return stop;
  }, [threadKey]);
  if (!copies.length) return null;
  const choose = (copy: (typeof copies)[number], use: boolean) => {
    try {
      if (use) {
        saveDraftCopy(
          threadKey,
          { text: readComposerDraft(threadKey), bindings: readComposerDraftBindings(threadKey) },
          localStorage,
        );
        if (!replaceComposerDraft(threadKey, copy.text, copy.bindings)) {
          setFailed(true);
          return;
        }
      }
      removeDraftCopy(threadKey, copy);
      setFailed(false);
      if (use || copies.length === 1) setOpen(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Trans>Review saved drafts</Trans>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="draft-copies">
          <DialogHeader className="pr-7">
            <DialogTitle>
              <Trans>Drafts from another window</Trans>
            </DialogTitle>
          </DialogHeader>
          {failed ? (
            <p role="alert">
              <Trans>Could not save the draft.</Trans>
            </p>
          ) : null}
          <ul className="flex max-h-[60vh] flex-col gap-4 overflow-auto">
            {copies.map((copy) => (
              <li key={JSON.stringify(copy)} className="flex min-w-0 flex-col gap-2">
                <p className="whitespace-pre-wrap break-words">{copy.text}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => choose(copy, true)}>
                    <Trans>Use this draft</Trans>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => choose(copy, false)}
                  >
                    <Trans>Delete this copy</Trans>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
