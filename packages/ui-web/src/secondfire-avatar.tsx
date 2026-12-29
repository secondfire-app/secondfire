import { botAvatarPhoto } from "@secondfire/contracts";
import { portraitGaze } from "@secondfire/core";
import { Flame, Portrait } from "@secondfire/secondfire-brand/web";
import { createContext, useContext, useState } from "react";
import type { BotAvatarProps } from "./bot-avatar.js";
import { useBotAvatarActivity } from "./bot-avatar-activity.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";

export { Flame };

export type PortraitEntry = { source: string; value: string; paused?: boolean; status: string };
export type PortraitRoster = ReadonlyMap<string, PortraitEntry>;
export const Portraits = createContext<PortraitRoster | null>(null);

type FaceProps = BotAvatarProps & { identity: string; size: number };

export function LiveFlame(props: FaceProps) {
  const portraits = useContext(Portraits);
  return portraits ? (
    <LivePortrait {...props} portraits={portraits} />
  ) : (
    <DefaultFlame {...props} />
  );
}

function LivePortrait({
  identity,
  status,
  activity,
  preview,
  size,
  className,
  color,
  portraits,
}: FaceProps & { portraits: PortraitRoster }) {
  const bot = portraits.get(identity);
  const value = preview || botAvatarPhoto(color) ? color : (bot?.value ?? color);
  const photo = botAvatarPhoto(value);
  const [unavailable, setUnavailable] = useState<string>();
  const showPhoto = photo && unavailable !== photo;
  const live = useBotAvatarActivity(identity, status ?? bot?.status);
  const gaze = preview
    ? "watching"
    : portraitGaze(activity ?? live, status ?? bot?.status, bot?.paused);
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(
    !showPhoto && gaze === "watching",
  );
  if (showPhoto) {
    return (
      <img
        src={photo}
        alt=""
        className={`look-portrait-photo ${className ?? ""}`}
        style={{ width: size, height: size }}
        onError={() => setUnavailable(photo)}
      />
    );
  }
  return (
    <Portrait
      value={value}
      identity={identity}
      size={size}
      className={className}
      gaze={gaze}
      svgRef={ref}
      still={!visible || reducedMotion}
    />
  );
}

function DefaultFlame({ identity, status, activity, preview, size, ...props }: FaceProps) {
  const liveActivity = useBotAvatarActivity(identity, status);
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(size >= 24);
  return (
    <Flame
      {...props}
      preview={preview}
      identity={identity}
      size={size}
      activity={preview ? "idle" : (activity ?? liveActivity)}
      moving={!reducedMotion}
      paused={!visible}
      svgRef={ref}
    />
  );
}
