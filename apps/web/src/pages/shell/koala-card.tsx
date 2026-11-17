/**
 * Koala: the agent's card as the second look draws it (17/11/2026, sheets 43 and 54). The
 * original's panel keeps its views (computer, routines, pages, checks, settings); the fork shows
 * the «settings» view as the card's home, with the other views as a group of rows under the
 * koala, and gives every inner view a key that goes back to the home.
 */

import { useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useKoalaListPage } from "./koala-look";

/** The koala at the top of the card: 128 on a phone, 96 in the panel of a wide screen. */
export function useKoalaCardKoala(): number {
  return useKoalaListPage() ? 128 : 96;
}

/** From an inner view back to the card's home. */
export function KoalaCardBack({ onBack }: { onBack: () => void }) {
  const { t } = useLingui();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-koala-glass="round"
      data-koala-card-back=""
      aria-label={t`Back`}
      onClick={onBack}
    >
      <ChevronLeft aria-hidden="true" />
    </Button>
  );
}

/**
 * Under the koala: the agent's name (it stays editable in place), its role in one line when it
 * has a description, and the «Edit» pill, which opens the card's settings.
 */
export function KoalaCardName({
  name,
  duty,
  onEdit,
}: {
  name: ReactNode;
  /** The agent's description, shown as its role in one line. */
  duty: string | null | undefined;
  onEdit: () => void;
}) {
  const { t } = useLingui();
  const line = duty?.trim();
  return (
    <div data-koala-card-name="">
      {name}
      {line ? (
        <p data-koala-card-role="" dir="auto">
          {line}
        </p>
      ) : null}
      <button type="button" data-koala-card-pill="" data-koala-press="" onClick={onEdit}>
        {t`Edit`}
      </button>
    </div>
  );
}
