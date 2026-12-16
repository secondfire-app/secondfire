import type { LogoAvatarActivity } from "@rakazo/core";
import type { Ref } from "react";
import { useContext } from "react";
import { DEFAULT_KOALA_APPEARANCE } from "./koala-appearance.js";
import { KoalaFace } from "./koala-face.js";
import { koalaStateForActivity } from "./koala-motion.js";
import { KoalaPreferencesContext } from "./koala-preferences.js";

export { KoalaCompanyFace } from "./koala-company-face.js";
export { KoalaFace } from "./koala-face.js";
export { koalaStateForActivity } from "./koala-motion.js";

export function useKoalaAppearance(id: string) {
  const preferences = useContext(KoalaPreferencesContext);
  return preferences?.data?.agents[id] ?? DEFAULT_KOALA_APPEARANCE;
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
export { Morbide } from "./morbide.js";

const mark = new URL("../assets/koala-logo.svg", import.meta.url).href;
export function PixelLogo({
  size,
  label,
  className,
  wordmark,
}: {
  size: number;
  label?: string;
  className?: string;
  wordmark?: boolean;
}) {
  const image = (
    <img
      src={mark}
      width={size}
      height={size}
      className={wordmark ? undefined : className}
      alt={label ?? ""}
    />
  );
  return wordmark ? (
    <div
      className={className}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontSize: size * 0.73,
        fontWeight: 700,
        letterSpacing: "-.06em",
      }}
    >
      {image}Secondfire
    </div>
  ) : (
    image
  );
}
