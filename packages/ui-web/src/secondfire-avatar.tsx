import { Flame } from "@secondfire/secondfire-brand/web";
import type { BotAvatarProps } from "./bot-avatar.js";
import { useBotAvatarActivity } from "./bot-avatar-activity.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";

export { Flame };

export function LiveFlame({
  identity,
  status,
  activity,
  preview,
  size,
  ...props
}: BotAvatarProps & { identity: string; size: number }) {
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
