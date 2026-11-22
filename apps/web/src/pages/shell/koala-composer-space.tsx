import { Button } from "@rakazo/ui-web";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { createContext, useContext, useState } from "react";
import "./koala-composer-space.css";

const ComposerSpace = createContext<{
  attach: RefObject<HTMLButtonElement | null>;
  /** Where the line above the field is drawn (KoalaComposerNoticeSlot), once it is on screen. */
  noticeSlot: HTMLDivElement | null;
  setNoticeSlot: (slot: HTMLDivElement | null) => void;
} | null>(null);
export const useKoalaComposerSpace = () => useContext(ComposerSpace);

/**
 * The field where one writes, as the fork frames it. Since the second look (17/11/2026) the
 * model is no longer chosen inside the field (it opens from the «…» key at the top of the chat),
 * so nothing is measured here any more: the frame only holds the place of the line above the
 * field. `bar` and `actions` stay in the signature the original's composer calls with.
 */
export function KoalaComposerSpace({
  bar: _bar,
  actions: _actions,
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
  const [noticeSlot, setNoticeSlot] = useState<HTMLDivElement | null>(null);
  return (
    <ComposerSpace.Provider value={{ attach, noticeSlot, setNoticeSlot }}>
      <fieldset {...props} data-koala-composer="" className={`koala-composer ${className ?? ""}`}>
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

/**
 * The place inside the field's row, at the end of the text, for a small sign. With the phone's
 * keyboard up the notice that Johnny reads the chat is drawn here as an eye, so it takes no row
 * of its own (koala-johnny-chat-notice.tsx finds it by this mark). Empty, it takes no room.
 */
export function KoalaComposerSignSlot() {
  return <span data-koala-composer-sign-slot="" className="contents" />;
}

/** The «+» key: a 36px disc inside the field (koala-apple.css). It attaches a file. */
export function KoalaComposerAttach({
  onAttach,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick"> & { onAttach: () => void }) {
  return <Button {...props} data-koala-key="attach" onClick={onAttach} />;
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
