import { useLingui } from "@lingui/react/macro";
import { reversingMarksWarning } from "@secondfire/core";

/** Stands above what it warns about, so it is read before the text and the buttons. */
export function ReversingMarksNotice({ show, id }: { show: boolean; id?: string }) {
  const { i18n } = useLingui();
  return show ? (
    <p
      id={id}
      role="note"
      data-testid="reversing-marks-notice"
      className="mb-2 border-s-2 border-warning ps-3 text-body-sm font-medium text-foreground"
    >
      {reversingMarksWarning(i18n.locale)}
    </p>
  ) : null;
}
