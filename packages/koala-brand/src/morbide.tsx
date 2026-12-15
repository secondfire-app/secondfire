import type { LogoAvatarActivity } from "@rakazo/core";
import { botEyeColor } from "@rakazo/core";
import type { Ref } from "react";
import { useMorbide } from "./use-morbide.js";

export function Morbide(props: {
  identity?: string;
  color: string;
  size: number;
  className?: string;
  activity?: LogoAvatarActivity;
  moving: boolean;
  paused: boolean;
  preview?: boolean;
  svgRef?: Ref<SVGSVGElement>;
  label?: string;
}) {
  const { size, label, className, svgRef } = props;
  const { color, body, eyes, units, edge } = useMorbide(props);
  return (
    <svg
      ref={svgRef}
      className={className}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      style={{ width: size, height: size, flex: "none", overflow: "visible" }}
      viewBox={`0 0 ${units} ${units}`}
      shapeRendering="crispEdges"
    >
      {edge && <path d={body} stroke={edge} strokeWidth={(2 * units) / size} fill="none" />}
      <path d={body} fill={color} />
      <path d={eyes} fill={botEyeColor} />
    </svg>
  );
}
