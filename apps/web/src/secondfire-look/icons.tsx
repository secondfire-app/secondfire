import type { AppMarkName } from "@secondfire/secondfire-brand/look-app-marks";
import { appMarks } from "@secondfire/secondfire-brand/look-app-marks";
import type { DrawingPart, IconName } from "@secondfire/secondfire-brand/look-icons";
import { icons } from "@secondfire/secondfire-brand/look-icons";

function draw(part: DrawingPart) {
  if ("d" in part) return <path key={part.d} {...part} />;
  if ("r" in part) return <circle key={`${part.cx} ${part.cy} ${part.r}`} {...part} />;
  return <rect key={`${part.x} ${part.y} ${part.width} ${part.height}`} {...part} />;
}

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name].map(draw)}
    </svg>
  );
}

export function AppMark({ name }: { name: AppMarkName }) {
  return (
    <span className="look-app" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="100%" height="100%" focusable="false">
        {appMarks[name].map(draw)}
      </svg>
    </span>
  );
}
