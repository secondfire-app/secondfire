/**
 * Koala: pieces shared by the windows that the second look draws as sheets from the bottom on a
 * phone (the new agent, sheet 49): the round X at the top left, and the koala's size.
 */

import { useLingui } from "@lingui/react/macro";
import { Button, DialogClose } from "@rakazo/ui-web";
import { XIcon } from "lucide-react";

/** The round X of a sheet: it closes the window as its own «Cancel» does. */
export function KoalaSheetClose({ disabled = false }: { disabled?: boolean }) {
  const { t } = useLingui();
  return (
    <DialogClose
      aria-label={t`Close`}
      disabled={disabled}
      render={
        <Button variant="ghost" size="icon-sm" data-koala-glass="round" data-koala-sheet-close="" />
      }
    >
      <XIcon aria-hidden="true" />
    </DialogClose>
  );
}

/** The new agent's koala: 112 on a phone, 104 in the window of a wide screen. */
export function useKoalaNewAgentKoala(): number {
  // 92 on a phone and on a wide screen, so the whole sheet shows without scrolling (comparison,
  // point 5).
  return 92;
}
