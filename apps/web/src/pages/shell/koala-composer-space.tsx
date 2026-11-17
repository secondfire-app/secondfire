import { useLingui } from "@lingui/react/macro";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import { Paperclip, SlidersHorizontal } from "lucide-react";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { useMedia } from "../../lib/pages";
import "./koala-composer-space.css";

type ModelDisplay = "full" | "menu";
/** The widest the model's name is drawn in the field on a phone (design of 15/11/2026). */
export const KOALA_MODEL_NARROW_WIDTH = 104;
/** What the message field keeps for itself on a phone (also in koala-composer-space.css). */
const KOALA_FIELD_NARROW_WIDTH = 96;
const ComposerSpace = createContext<{
  display: ModelDisplay;
  compact: boolean;
  modelTrigger: RefObject<HTMLButtonElement | null>;
  attach: RefObject<HTMLButtonElement | null>;
  /** Where the line above the field is drawn (KoalaComposerNoticeSlot), once it is on screen. */
  noticeSlot: HTMLDivElement | null;
  setNoticeSlot: (slot: HTMLDivElement | null) => void;
} | null>(null);
export const useKoalaComposerSpace = () => useContext(ComposerSpace);

/** Reserve the field and the existing controls before admitting the fork's model picker. */
export function KoalaComposerSpace({
  bar,
  actions,
  attach,
  children,
  className,
  ...props
}: ComponentProps<"fieldset"> & {
  bar: RefObject<HTMLDivElement | null>;
  actions: RefObject<HTMLDivElement | null>;
  attach: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const compact = useMedia("(max-width: 479px)");
  const modelTrigger = useRef<HTMLButtonElement>(null);
  const [display, setDisplay] = useState<ModelDisplay>("full");
  const [noticeSlot, setNoticeSlot] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = bar.current;
    const controls = actions.current;
    if (!element || !controls) return;
    const measure = () => {
      const model = modelTrigger.current;
      if (!compact || !model) {
        setDisplay("full");
        return;
      }
      const style = getComputedStyle(element);
      const gap = Number.parseFloat(getComputedStyle(controls).columnGap) || 0;
      const modelWidth = model.getBoundingClientRect().width;
      const otherControls =
        controls.getBoundingClientRect().width - modelWidth - (modelWidth ? gap : 0);
      const available =
        element.getBoundingClientRect().width -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0) -
        (Number.parseFloat(style.paddingLeft) || 0) -
        (Number.parseFloat(style.paddingRight) || 0) -
        (attach.current?.getBoundingClientRect().width ?? 32) -
        2 * (Number.parseFloat(style.columnGap) || 0) -
        KOALA_FIELD_NARROW_WIDTH -
        otherControls -
        gap;
      // The full trigger adds 18px padding, a 12px chevron and a 6px gap to its label.
      const labelWidth = model.querySelector<HTMLElement>("[data-model-name]")?.scrollWidth;
      const fullWidth = labelWidth ? labelWidth + 36 : Number.POSITIVE_INFINITY;
      // On a phone the model is always written in words, 104px wide at most (the name is cut
      // after that); when even that does not fit, it moves into the «+» menu.
      setDisplay(available >= Math.min(fullWidth, KOALA_MODEL_NARROW_WIDTH) ? "full" : "menu");
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    resize.observe(controls);
    // Draft, recording and run state change the set of controls; names can change after a fetch.
    const changes = new MutationObserver(measure);
    changes.observe(controls, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden", "data-model-display"],
    });
    return () => {
      resize.disconnect();
      changes.disconnect();
    };
  }, [compact, bar, actions, attach]);
  return (
    <ComposerSpace.Provider
      value={{ display, compact, modelTrigger, attach, noticeSlot, setNoticeSlot }}
    >
      <fieldset {...props} className={`koala-composer ${className ?? ""}`}>
        {children}
      </fieldset>
    </ComposerSpace.Provider>
  );
}

/**
 * The place right above the field for one line of notice. Today only «Nessun abbonamento
 * collegato», which the model picker draws here while no subscription is connected.
 */
export function KoalaComposerNoticeSlot() {
  const space = useKoalaComposerSpace();
  return <div ref={space?.setNoticeSlot} data-koala-composer-notice-slot />;
}

/** The attachment button gains a model entry only when that control no longer fits beside text. */
export function KoalaComposerAttach({
  onAttach,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick"> & { onAttach: () => void }) {
  const { t } = useLingui();
  const space = useKoalaComposerSpace();
  if (space?.display !== "menu") return <Button {...props} onClick={onAttach} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button {...props} aria-label={t`More`} />} />
      <DropdownMenuContent side="top" align="start" className="w-52">
        <DropdownMenuItem onClick={onAttach}>
          <Paperclip />
          {t`Attach file`}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => requestAnimationFrame(() => space.modelTrigger.current?.click())}
        >
          <SlidersHorizontal />
          {t`Model and effort`}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A visual single-line placeholder; the textarea retains its accessible placeholder and name. */
export function KoalaComposerField({
  placeholder,
  hidden,
  children,
}: {
  placeholder?: string;
  hidden: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative min-w-[8rem] flex-1" hidden={hidden}>
      {children}
      {placeholder ? (
        <span aria-hidden="true" className="koala-composer-placeholder text-body-lg">
          {placeholder}
        </span>
      ) : null}
    </div>
  );
}
