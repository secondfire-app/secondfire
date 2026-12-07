import type { LogoAvatarActivity } from "@rakazo/core";
import type { Ref } from "react";
import { useSyncExternalStore } from "react";
import type { KoalaAppearance } from "./koala-appearance.js";
import { DEFAULT_KOALA_APPEARANCE, readKoalaAppearance } from "./koala-appearance.js";
import { KoalaFace } from "./koala-face.js";
import { koalaStateForActivity } from "./koala-motion.js";

export { KoalaCompanyFace } from "./koala-company-face.js";
export { KoalaFace } from "./koala-face.js";
export { koalaStateForActivity } from "./koala-motion.js";

const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; appearance: KoalaAppearance }>();
const key = (scope: string, id: string) => `koalaAppearance:${scope}:${id}`;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

export function useKoalaAppearance(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!id) return DEFAULT_KOALA_APPEARANCE;
      try {
        const storageKey = key(window.localStorage.getItem("rakazo:space-id") ?? "", id);
        const raw = window.localStorage.getItem(storageKey);
        const saved = cache.get(storageKey);
        if (saved && saved.raw === raw) return saved.appearance;
        const appearance =
          readKoalaAppearance(JSON.parse(raw ?? "null")) ?? DEFAULT_KOALA_APPEARANCE;
        cache.set(storageKey, { raw, appearance });
        return appearance;
      } catch {
        return DEFAULT_KOALA_APPEARANCE;
      }
    },
    () => DEFAULT_KOALA_APPEARANCE,
  );
}

export function saveKoalaAppearance(id: string, appearance: KoalaAppearance) {
  window.localStorage.setItem(
    key(window.localStorage.getItem("rakazo:space-id") ?? "", id),
    JSON.stringify(appearance),
  );
  for (const listener of listeners) listener();
}

export function AgentKoala({
  identity,
  color,
  size,
  className,
  activity,
  moving,
  paused,
  svgRef,
}: {
  identity: string;
  color: string;
  size: number;
  className?: string;
  activity: LogoAvatarActivity;
  moving: boolean;
  paused: boolean;
  svgRef: Ref<SVGSVGElement>;
}) {
  const appearance = useKoalaAppearance(identity);
  return (
    <KoalaFace
      appearance={appearance}
      color={color}
      size={size}
      className={className}
      state={koalaStateForActivity(activity)}
      activity={activity}
      moving={moving}
      paused={paused}
      svgRef={svgRef}
    />
  );
}

export function isKoalaRenderer() {
  return typeof document !== "undefined" && document.documentElement.dataset.koalaPilot === "true";
}
