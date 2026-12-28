/**
 * The koala's drawing — INTERFACE. Other code builds on these names (the look's styles, the
 * greeting of a new chat, tests): keep them stable, and change this list with them.
 * koala-face.test.tsx checks that every name below is drawn and documented.
 *
 * Root `<svg>` (viewBox `-4.667 -4.667 65.333 65.333`: the 56-unit grid inside its tile;
 * transforms are in grid units, with `transform-box: view-box`):
 *   class `koala-face koala-segno secondfire-logo-avatar`, plus the caller's `className`
 *   `data-stato`   one of the eleven states (SECONDFIRE_STATES in ./secondfire-forms.js): riposo, ascolta,
 *                  pensa, lavora, scrive, finito, permesso, errore, dorme, saluta, festeggia
 *   `data-motion`  "true" while it may move; "false" shows the state's still pose
 *   `data-paused`  "true" off screen or in a hidden tab
 *   `data-piccolo` below 24 px (nothing moves) · `data-respira` from 64 px (breathes at rest)
 *   `data-grande`  from 112 px (no tile, a shadow in the light theme)
 *   `data-colorato` an agent's koala: fur in its color, dark nose, no tile (Koala fork, 19/11/2026)
 *   `data-ears` `data-nose` `data-fur` `data-color` the look as drawn, `data-activity`
 *   `data-working`, `role="img"` + `aria-label` when it is the only name, else `aria-hidden`
 * Children, in order:
 *   `rect:first-child`  the dark tile of the logo below 112 px, or when `tile` asks for it (the
 *                       theme hides it in dark mode); an agent's colored koala has none
 *   `g.koala-corpo`     the whole face (pivot 28 46), containing:
 *     `g.koala-ol[data-parte="orecchio-sinistro"]`  left ear (pivot 12.75 25)
 *     `g.koala-od[data-parte="orecchio-destro"]`    right ear (pivot 43.25 25)
 *     `g[data-parte="testa"]`, `g[data-parte="naso"]`
 *     `g.koala-occhio[data-parte="occhio-sinistro"]`, `g.koala-occhio[data-parte="occhio-destro"]`
 *       each with `rect.koala-quadro` (the square eye) and, in smiling states,
 *       `path.koala-sorriso` (the arc)
 *   `path.koala-z` (dorme) and `circle.koala-puntino` with `--koala-angolo` (festeggia)
 * Props: `state` picks the movement (BotAvatar and LogoAvatar pass `state`, `label` and
 * `className` through); `moving`, `paused`, `tile`, `label`, `activity`, `svgRef`.
 */

import type { CSSProperties, ReactNode, Ref } from "react";
import { memo, useId, useMemo } from "react";
import type { SecondfireAppearance } from "./secondfire-appearance.js";
import type { SecondfireFacet } from "./secondfire-forms.js";
import {
  SECONDFIRE_BARE_FROM,
  SECONDFIRE_EYES,
  SECONDFIRE_LOGO_BACKGROUND,
  SECONDFIRE_NOSE_LIGHT,
  SECONDFIRE_PARTY_DOT,
  SECONDFIRE_SLEEP_MARK,
  SECONDFIRE_TILE,
  SECONDFIRE_VIEWBOX,
  secondfireDrawing,
  secondfireFacetPaths,
  secondfireSmilePath,
} from "./secondfire-forms.js";
import type { SecondfireState } from "./secondfire-motion.js";
import { SECONDFIRE_MOTION } from "./secondfire-motion.js";
import "./secondfire-face.css";

/** Below this size nothing moves, not even the blink: it would only read as jitter in a list. */
const SECONDFIRE_STILL_BELOW = 24;
/** Only a koala this large breathes at rest. */
const SECONDFIRE_BREATHES_FROM = 64;
const DOT_ANGLES = [-60, 0, 60, 120, 180, 240];

function Facets({ facets }: { facets: readonly SecondfireFacet[] }) {
  return secondfireFacetPaths(facets).map(({ fill, d }) => (
    // The outline is what tells two paths of one tone apart.
    <path key={d} d={d} fill={fill} stroke={fill} strokeWidth="0.3" strokeLinejoin="round" />
  ));
}

/**
 * The one drawing of the koala: six parts that move on their own (left ear, right ear, head,
 * nose, two eyes) inside one group for the whole face. `state` picks one of the eleven
 * movements; `moving` false shows the state's still pose.
 */
export const SecondfireFace = memo(function SecondfireFace({
  appearance,
  color,
  size,
  state = "riposo",
  activity,
  moving = false,
  paused = false,
  tile,
  label,
  className,
  svgRef,
  eyesClassName,
  children,
}: {
  appearance?: SecondfireAppearance;
  /**
   * The agent's resolved palette color: it colors the fur, and the nose is dark. Without it the
   * koala is the logo: white fur on the dark tile.
   */
  color?: string;
  size: number;
  state?: SecondfireState;
  /** The run activity behind the state, exposed for styles and tests. */
  activity?: string;
  moving?: boolean;
  paused?: boolean;
  /** The dark tile. By default only the logo has it, below 112 px (hidden in the dark theme). */
  tile?: boolean;
  /** Names the koala for screen readers; without it the koala is decoration and is hidden. */
  label?: string;
  className?: string;
  svgRef?: Ref<SVGSVGElement>;
  /**
   * Koala fork, koala dell'azienda (21/11/2026): a class for one group around both eyes, so a
   * company's koala can move them together with its sunglasses.
   */
  eyesClassName?: string;
  /** Drawn last, on the koala's grid: the company koala's sunglasses. */
  children?: ReactNode;
}) {
  const gradient = `koala-${useId().replace(/[^a-zA-Z0-9-_]/g, "")}`;
  // Koala fork: an agent's koala is colored (Leonardo, 19/11/2026); the logo stays white.
  const colored = color !== undefined;
  const drawing = useMemo(
    () => secondfireDrawing(appearance, color, size, colored),
    [appearance, color, size, colored],
  );
  const tiny = size < SECONDFIRE_STILL_BELOW;
  const shown: SecondfireState = tiny ? "riposo" : state;
  const bare = size >= SECONDFIRE_BARE_FROM;
  const smiles = "smile" in SECONDFIRE_MOTION[shown];
  const { nose } = drawing;
  const eyes = SECONDFIRE_EYES.centers.map(([cx, cy], index) => (
    <g
      key={cx}
      className="koala-occhio"
      data-parte={index === 0 ? "occhio-sinistro" : "occhio-destro"}
    >
      <rect
        className="koala-quadro"
        x={cx - SECONDFIRE_EYES.side / 2}
        y={cy - SECONDFIRE_EYES.side / 2}
        width={SECONDFIRE_EYES.side}
        height={SECONDFIRE_EYES.side}
        rx={SECONDFIRE_EYES.radius}
        fill={SECONDFIRE_EYES.fill}
      />
      {smiles ? (
        <path
          className="koala-sorriso"
          d={secondfireSmilePath(cx, cy)}
          fill="none"
          stroke={SECONDFIRE_EYES.fill}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : null}
    </g>
  ));
  return (
    <svg
      ref={svgRef}
      viewBox={SECONDFIRE_VIEWBOX}
      width={size}
      height={size}
      // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
      style={{ width: size, height: size }}
      className={["koala-face koala-segno secondfire-logo-avatar shrink-0", className]
        .filter(Boolean)
        .join(" ")}
      data-stato={shown}
      data-activity={activity}
      data-working={
        activity === undefined ? undefined : activity !== "idle" && activity !== "error"
      }
      data-motion={moving && !tiny}
      data-paused={paused}
      data-piccolo={tiny ? "" : undefined}
      data-grande={bare ? "" : undefined}
      data-colorato={colored ? "" : undefined}
      data-respira={size >= SECONDFIRE_BREATHES_FROM ? "" : undefined}
      data-ears={drawing.appearance.ears}
      data-nose={drawing.appearance.nose}
      data-fur={drawing.appearance.fur}
      data-color={color ?? SECONDFIRE_LOGO_BACKGROUND}
      data-vector-body="true"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {(tile ?? (!bare && !colored)) ? (
        <rect
          x={SECONDFIRE_TILE.x}
          y={SECONDFIRE_TILE.y}
          width={SECONDFIRE_TILE.size}
          height={SECONDFIRE_TILE.size}
          rx={SECONDFIRE_TILE.radius}
          fill={SECONDFIRE_LOGO_BACKGROUND}
        />
      ) : null}
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={nose.top} />
          <stop offset="1" stopColor={nose.bottom} />
        </linearGradient>
      </defs>
      <g className="koala-corpo">
        <g className="koala-ol" data-parte="orecchio-sinistro">
          <Facets facets={drawing.leftEar} />
        </g>
        <g className="koala-od" data-parte="orecchio-destro">
          <Facets facets={drawing.rightEar} />
        </g>
        <g data-parte="testa">
          <Facets facets={drawing.head} />
        </g>
        <g data-parte="naso">
          <path d={nose.path} fill={`url(#${gradient})`} />
          {nose.light ? (
            <ellipse
              cx={nose.light.cx}
              cy={nose.light.cy}
              rx={nose.light.rx}
              ry={nose.light.ry}
              fill={SECONDFIRE_NOSE_LIGHT}
              opacity={nose.light.opacity}
            />
          ) : null}
        </g>
        {eyesClassName ? <g className={eyesClassName}>{eyes}</g> : eyes}
      </g>
      {moving && shown === "dorme"
        ? [43, 48.5].map((x) => (
            <path
              key={x}
              className="koala-z"
              d={`M${x} 18h3.2l-3.2 3.2h3.2`}
              fill="none"
              stroke={SECONDFIRE_SLEEP_MARK}
              strokeWidth="0.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))
        : null}
      {moving && shown === "festeggia"
        ? DOT_ANGLES.map((angle, index) => (
            <circle
              key={angle}
              className="koala-puntino"
              cx="28"
              cy="28"
              r="1.5"
              fill={index % 2 === 0 ? nose.top : SECONDFIRE_PARTY_DOT}
              style={{ "--koala-angolo": `${angle}deg` } as CSSProperties}
            />
          ))
        : null}
      {children}
    </svg>
  );
});
