import { useLingui } from "@lingui/react/macro";
import {
  editMarkedField,
  hasReversingMarks,
  markedFieldWords,
  reversingMarksWarning,
  showReversingMarks,
  stripReversingMarks,
} from "@secondfire/core";
import { Button } from "@secondfire/ui-web";
import type { ChangeEvent, ReactNode } from "react";
import { Fragment, useCallback, useId, useState } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;

type MarkedFieldProps = {
  value: string;
  readOnly: boolean;
  autoFocus: boolean;
  onChange: (event: ChangeEvent<Field>) => void;
};

/**
 * A field that may hold marks. With one it is read-only and shows codes, until the person asks to
 * remove them. `value` is what will be sent and `original` what the field started from.
 */
export function MarkedField({
  value,
  original,
  onChange,
  disabled,
  children,
}: {
  value: string;
  original: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: (field: MarkedFieldProps) => ReactNode;
}) {
  const { i18n } = useLingui();
  const words = markedFieldWords(i18n.locale);
  const [removed, setRemoved] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const locked = hasReversingMarks(value);
  return (
    <div className="min-w-0 flex-1">
      {/* A new control per mode, so undo cannot reach back into what the other one showed. */}
      <Fragment key={locked ? "locked" : "open"}>
        {children({
          value: locked ? showReversingMarks(value) : value,
          readOnly: locked,
          autoFocus: unlocked && !locked,
          onChange: (event) => {
            const next = editMarkedField(value, event.target.value);
            if (next.removed) setRemoved(true);
            onChange(next.value);
          },
        })}
      </Fragment>
      {removed ? (
        <p role="status" className="mt-1 text-body-sm font-medium text-foreground">
          {words.removed}
        </p>
      ) : null}
      {locked || (hasReversingMarks(original) && value !== original) ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1"
          disabled={disabled}
          onClick={() => {
            setRemoved(false);
            setUnlocked(locked);
            onChange(locked ? stripReversingMarks(value) : original);
          }}
        >
          {locked ? words.unlock : words.restore}
        </Button>
      ) : null}
    </div>
  );
}

const CONTROLS = "a[href], button, input, textarea, [role=button], [role=checkbox], [role=radio]";

/** Keeps every control of a card described by its warning, however and whenever it appears. */
function describeControls(notice: HTMLElement) {
  const scope = notice.closest("[data-marks-scope]") ?? notice.parentElement;
  if (!scope) return;
  const ids = (control: Element) =>
    (control.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  // A menu opens outside the card, so its items are reached through the button that opened it.
  const controls = () => {
    const found = [...scope.querySelectorAll(CONTROLS)];
    for (const trigger of [...found]) {
      const menu = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
      if (menu) found.push(...menu.querySelectorAll("[role^=menuitem]"));
    }
    return found;
  };
  const link = () => {
    for (const control of controls()) {
      const described = ids(control);
      if (!described.includes(notice.id))
        control.setAttribute("aria-describedby", [...described, notice.id].join(" "));
    }
  };
  link();
  const observer = new MutationObserver(link);
  observer.observe(document.body, {
    attributeFilter: ["aria-controls", "aria-describedby"],
    childList: true,
    subtree: true,
  });
  return () => {
    observer.disconnect();
    for (const control of controls()) {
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
