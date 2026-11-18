import type { ComponentProps, CSSProperties, RefObject } from "react";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { useMedia } from "../../lib/pages/pages";
import "./koala-chat-viewport.css";

const MobileChatViewport = createContext(false);

/** Safari's keyboard changes the visual viewport without resizing the layout viewport. */
export function KoalaChatViewport({
  enabled = true,
  className,
  style,
  children,
  ...props
}: ComponentProps<"main"> & { enabled?: boolean }) {
  const narrow = useMedia("(max-width: 479px)");
  const active = enabled && narrow;
  const [viewport, setViewport] = useState<CSSProperties>();
  useLayoutEffect(() => {
    const visible = window.visualViewport;
    if (!active || !visible) return;
    const sync = () => {
      // Preserve native pinch zoom; it must not resize and reflow the chat.
      if (visible.scale !== 1) return;
      setViewport({
        "--koala-viewport-height": `${visible.height}px`,
        "--koala-viewport-top": `${visible.offsetTop}px`,
        "--koala-viewport-bottom-gap": `${Math.max(0, document.documentElement.clientHeight - visible.height - visible.offsetTop)}px`,
      } as CSSProperties);
    };
    sync();
    visible.addEventListener("resize", sync);
    visible.addEventListener("scroll", sync);
    return () => {
      visible.removeEventListener("resize", sync);
      visible.removeEventListener("scroll", sync);
    };
  }, [active]);
  return (
    <MobileChatViewport value={active}>
      <main
        {...props}
        data-koala-chat-viewport=""
        className={`${enabled ? "koala-chat-viewport" : ""} ${className ?? ""}`}
        style={active ? { ...style, ...viewport } : style}
      >
        {children}
      </main>
    </MobileChatViewport>
  );
}

/** Keep tail-following through keyboard/composer resizing without moving a reader browsing history. */
export function useKoalaTranscriptViewport(
  scrollRef: RefObject<HTMLDivElement | null>,
  following: RefObject<boolean>,
  snapToEnd: () => void,
) {
  const active = useContext(MobileChatViewport);
  const height = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!active || !element) return;
    height.current = element.clientHeight;
    const observer = new ResizeObserver(() => {
      height.current = element.clientHeight;
      if (following.current) snapToEnd();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, scrollRef, following, snapToEnd]);
  // A resize can dispatch scroll before ResizeObserver; that is not a reader leaving the tail.
  return () => active && following.current && scrollRef.current?.clientHeight !== height.current;
}
