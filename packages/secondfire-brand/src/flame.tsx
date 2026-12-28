import type { LogoAvatarActivity } from "@secondfire/core";
import type { Ref } from "react";
import { useId } from "react";
import { useFlame } from "./use-flame.js";
import "./flame.css";

export function Flame(props: {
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
  const { color, body, eyes, back, front, detail, units, edge, eyeColor, cut, transform, gaze } =
    useFlame(props);
  const clip = useId();
  return (
    <svg
      ref={svgRef}
      className={className}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      style={{ width: size, height: size, flex: "none", overflow: "visible" }}
      viewBox={`0 0 ${units} ${units}`}
    >
      {cut && (
        <defs>
          <clipPath id={clip}>
            <path d={cut} />
          </clipPath>
        </defs>
      )}
      <g className={size >= 24 && props.moving && !props.paused ? "secondfire-flame" : undefined}>
        <g transform={transform} clipPath={cut ? `url(#${clip})` : undefined}>
          {back && <path d={back} fill={detail} />}
          {edge && (
            <path
              d={body}
              stroke={edge}
              strokeWidth={(2 * units) / size}
              strokeLinejoin="round"
              fill="none"
            />
          )}
          <path d={body} fill={color} />
          {front && <path d={front} fill={detail} />}
          <path d={eyes} fill={eyeColor} transform={gaze} />
        </g>
      </g>
    </svg>
  );
}
