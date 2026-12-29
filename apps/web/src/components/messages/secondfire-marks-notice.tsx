import { useLingui } from "@lingui/react/macro";
import { editedWithMarks, reversingMarksWarning, showReversingMarks } from "@secondfire/core";
import type { ChangeEvent, SyntheticEvent } from "react";
import { useCallback, useId, useRef } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Value and handlers for a field that shows marks as codes while keeping the stored characters. */
export function useMarkedField() {
  const selection = useRef<{ start: number; end: number }>(undefined);
  return (stored: string, change: (value: string) => void) => ({
    value: showReversingMarks(stored),
    onSelect: (event: SyntheticEvent<Field>) => {
      const { selectionStart, selectionEnd } = event.currentTarget;
      selection.current =
        selectionStart === null || selectionEnd === null
          ? undefined
          : { start: selectionStart, end: selectionEnd };
    },
    onChange: (event: ChangeEvent<Field>) => {
      const { value, selectionStart } = event.target;
      change(editedWithMarks(stored, value, selection.current, selectionStart ?? undefined));
    },
  });
}

const CONTROLS = "a[href], button, input, textarea, [role=button], [role=checkbox], [role=radio]";

/** Keeps every control of a card described by its warning, however and whenever it appears. */
function describeControls(notice: HTMLElement) {
  const scope = notice.closest("[data-marks-scope]") ?? notice.parentElement;
  if (!scope) return;
  const ids = (control: Element) =>
    (control.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  const link = () => {
    for (const control of scope.querySelectorAll(CONTROLS)) {
      const described = ids(control);
      if (!described.includes(notice.id))
        control.setAttribute("aria-describedby", [...described, notice.id].join(" "));
    }
  };
  link();
  const observer = new MutationObserver(link);
  observer.observe(scope, {
    attributeFilter: ["aria-describedby"],
    childList: true,
    subtree: true,
  });
  return () => {
    observer.disconnect();
    for (const control of scope.querySelectorAll(CONTROLS)) {
      const rest = ids(control).filter((id) => id !== notice.id);
      if (rest.length) control.setAttribute("aria-describedby", rest.join(" "));
      else control.removeAttribute("aria-describedby");
    }
  };
}

/**
 * Stands above what it warns about, so it is read before the text and the buttons. It describes the
 * controls around it: those of its parent, or of the closest `data-marks-scope`.
 */
export function ReversingMarksNotice({ show }: { show: boolean }) {
  const { i18n } = useLingui();
  const id = useId();
  const ref = useCallback(
    (node: HTMLElement | null) => (node ? describeControls(node) : undefined),
    [],
  );
  return show ? (
    <p
      ref={ref}
      id={id}
      role="note"
      data-testid="reversing-marks-notice"
      className="mb-2 border-s-2 border-warning ps-3 text-body-sm font-medium text-foreground"
    >
      {reversingMarksWarning(i18n.locale)}
    </p>
  ) : null;
}
