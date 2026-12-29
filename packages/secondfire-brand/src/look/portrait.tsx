import type { Gaze } from "@secondfire/core";
import { expandHex, eyeArcs, flameArt, shippedHash } from "@secondfire/core";
import type { CSSProperties, Ref } from "react";

/** Every size uses the same 32-unit drawing. Only the eyes move. */
export function Portrait({
  value,
  identity,
  size,
  className,
  gaze = "watching",
  still,
  svgRef,
}: {
  value: string;
  identity: string;
  size: number;
  className?: string;
  gaze?: Gaze;
  still?: boolean;
  svgRef?: Ref<SVGSVGElement>;
}) {
  const { body, back, front, color, detail, eyes, shape, eyeColor } = flameArt(value, identity, 32);
  const closed = gaze === "paused" || gaze === "finished";
  const phase = shippedHash(identity) % 5000;
  const rgb = Number.parseInt(expandHex(color), 16);
  const pale = (rgb >> 16) * 0.3 + ((rgb >> 8) & 255) * 0.59 + (rgb & 255) * 0.11 > 225;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      ref={svgRef}
      className={`look-portrait ${className ?? ""}`}
      viewBox="0 0 32 32"
      style={
        {
          width: size,
          height: size,
          flex: "none",
          "--look-blink-delay": `-${phase}ms`,
        } as CSSProperties
      }
      data-gaze={gaze}
      data-still={still || undefined}
      data-pale={pale || undefined}
    >
      {back ? <path d={back} fill={detail} /> : null}
      <path d={body} fill={color} />
      {front ? <path d={front} fill={detail} /> : null}
      {closed ? (
        <g fill="none" stroke={eyeColor} strokeLinecap="round" strokeWidth={1.7}>
          {eyeArcs(shape, gaze).map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      ) : (
        <path className="look-eyes" d={eyes} fill={eyeColor} />
      )}
    </svg>
  );
}
