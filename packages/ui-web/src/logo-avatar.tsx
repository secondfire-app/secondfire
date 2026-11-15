import type { KoalaAppearance } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { LogoAvatarActivity } from "@rakazo/core";
import { KOALA_LOGO_BACKGROUND, logoAvatarTraits } from "@rakazo/core";
import { memo } from "react";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { cn } from "./lib/utils.js";
import { LogoAvatarBody } from "./logo-avatar-body.js";
import "./logo-avatar.css";

/** Keeps the upstream component contract; activity is projected onto the four supplied poses. */
export const LogoAvatar = memo(function LogoAvatar({
  activity = "idle",
  size = 38,
  avatarValue,
  koalaAppearance,
  identity,
  label,
  motion = true,
  className,
}: {
  activity?: LogoAvatarActivity;
  size?: number;
  avatarValue?: string;
  koalaAppearance?: KoalaAppearance;
  identity?: string;
  label?: string;
  motion?: boolean;
  className?: string;
}) {
  const parsed = avatarValue ? parseBotAvatarValue(avatarValue) : null;
  const color =
    identity || (parsed && "color" in parsed)
      ? logoAvatarTraits(
          identity || "default",
          parsed && "color" in parsed ? parsed.color : undefined,
        ).color
      : KOALA_LOGO_BACKGROUND;
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const state =
    activity === "idle"
      ? "fermo"
      : activity === "writing"
        ? "scrive"
        : activity === "error"
          ? "errore"
          : "pensa";
  return (
    <svg
      ref={ref}
      viewBox="0 0 56 56"
      style={{ width: size, height: size }}
      data-ears={koalaAppearance?.ears ?? "classiche"}
      data-nose={koalaAppearance?.nose ?? "classico"}
      width={size}
      height={size}
      className={cn("rakazo-logo-avatar koala-segno shrink-0", className)}
      data-activity={activity}
      data-working={activity !== "idle" && activity !== "error"}
      data-stato={state}
      data-tema="scuro"
      data-vector-body="true"
      data-motion={canMove && !reducedMotion}
      data-paused={!visible}
      data-piccolo={size < 24 ? "" : undefined}
      data-color={color}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect width="56" height="56" rx="12" fill={KOALA_LOGO_BACKGROUND} />
      <g transform="translate(4 4) scale(0.8571428571)">
        <LogoAvatarBody id="koala" color={color} koalaAppearance={koalaAppearance} />
      </g>
    </svg>
  );
});
