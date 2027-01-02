import type { AppMarkName } from "@secondfire/secondfire-brand/look-app-marks";
import { appMarks } from "@secondfire/secondfire-brand/look-app-marks";
import type { DrawingPart, IconName } from "@secondfire/secondfire-brand/look-icons";
import { drawingElement, icons, lineIcon } from "@secondfire/secondfire-brand/look-icons";

import { createElement } from "react";

function draw(part: DrawingPart) {
  const { shape, key } = drawingElement(part);
  return createElement(shape, { key, ...part });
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
      {...lineIcon}
      stroke="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name].map(draw)}
    </svg>
  );
}

export function AppMark({ name }: { name: AppMarkName }) {
  return (
    <svg viewBox="0 0 16 16" width="100%" height="100%" aria-hidden="true" focusable="false">
      {appMarks[name].map(draw)}
    </svg>
  );
}
