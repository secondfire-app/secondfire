import type { KoalaAppearance } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { KoalaState, LogoAvatarActivity } from "@rakazo/core";
import { KOALA_MOTION, koalaStateForActivity, logoAvatarTraits } from "@rakazo/core";
import { memo } from "react";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { KOALA_STILL_BELOW, KoalaFace } from "./koala-face.js";

/**
 * Keeps the upstream component contract and draws the definitive koala. The run's activity is
 * projected onto the states the product knows; `state` shows any of the eleven directly
 * (a greeting, a celebration) and wins over the activity.
 */
export const KoalaLogoAvatar = memo(function KoalaLogoAvatar({
  activity = "idle",
  state,
  size = 38,
  avatarValue,
  koalaAppearance,
  identity,
  label,
  motion = true,
  tile,
  className,
}: {
  activity?: LogoAvatarActivity;
  state?: KoalaState;
  size?: number;
  avatarValue?: string;
  koalaAppearance?: KoalaAppearance;
  identity?: string;
  label?: string;
  motion?: boolean;
  /** Force the dark tile on or off; by default it follows the size and the theme. */
  tile?: boolean;
  className?: string;
}) {
  const parsed = avatarValue ? parseBotAvatarValue(avatarValue) : null;
  const color =
    identity || (parsed && "color" in parsed)
      ? logoAvatarTraits(
          identity || "default",
          parsed && "color" in parsed ? parsed.color : undefined,
        ).color
      : undefined;
  const shown = state ?? koalaStateForActivity(activity);
  // A static koala still shows the pose of a lasting state; it only never plays anything.
  // Below 24 px nothing moves, so no observer is spent on it either.
  const canMove = motion && size >= KOALA_STILL_BELOW;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const oneShot = !KOALA_MOTION[shown].loop;
  return (
    <KoalaFace
      svgRef={ref}
      appearance={koalaAppearance}
      color={color}
      size={size}
      activity={activity}
      state={!motion && oneShot && shown !== "errore" ? "riposo" : shown}
      moving={canMove && !reducedMotion}
      paused={!visible}
      tile={tile}
      label={label}
      className={className}
    />
  );
});
