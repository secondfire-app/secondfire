/**
 * The koala's drawing — INTERFACE. Other code builds on these names (the look's styles, the
 * greeting of a new chat, tests): keep them stable, and change this list with them.
 * koala-face.test.tsx checks that every name below is drawn and documented.
 *
 * Root `<svg>` (viewBox `-4.667 -4.667 65.333 65.333`: the 56-unit grid inside its tile;
 * transforms are in grid units, with `transform-box: view-box`):
 *   class `koala-face koala-segno rakazo-logo-avatar`, plus the caller's `className`
 *   `data-stato`   one of the eleven states (KOALA_STATES in ./koala-forms.js): riposo, ascolta,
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
import type { KoalaAppearance } from "./koala-appearance.js";
import type { KoalaFacet } from "./koala-forms.js";
import {
  KOALA_BARE_FROM,
  KOALA_EYES,
  KOALA_LOGO_BACKGROUND,
  KOALA_NOSE_LIGHT,
  KOALA_PARTY_DOT,
  KOALA_SLEEP_MARK,
  KOALA_TILE,
  KOALA_VIEWBOX,
  koalaDrawing,
  koalaFacetPaths,
  koalaSmilePath,
} from "./koala-forms.js";
import type { KoalaState } from "./koala-motion.js";
import { KOALA_MOTION } from "./koala-motion.js";
import "./koala-face.css";

/** Below this size nothing moves, not even the blink: it would only read as jitter in a list. */
const KOALA_STILL_BELOW = 24;
/** Only a koala this large breathes at rest. */
const KOALA_BREATHES_FROM = 64;
const DOT_ANGLES = [-60, 0, 60, 120, 180, 240];

function Facets({ facets }: { facets: readonly KoalaFacet[] }) {
  return koalaFacetPaths(facets).map(({ fill, d }) => (
    // The outline is what tells two paths of one tone apart.
    <path key={d} d={d} fill={fill} stroke={fill} strokeWidth="0.3" strokeLinejoin="round" />
  ));
}

/**
 * The one drawing of the koala: six parts that move on their own (left ear, right ear, head,
 * nose, two eyes) inside one group for the whole face. `state` picks one of the eleven
 * movements; `moving` false shows the state's still pose.
 */
export const KoalaFace = memo(function KoalaFace({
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
  appearance?: KoalaAppearance;
  /**
   * The agent's resolved palette color: it colors the fur, and the nose is dark. Without it the
   * koala is the logo: white fur on the dark tile.
   */
  color?: string;
  size: number;
  state?: KoalaState;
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
    () => koalaDrawing(appearance, color, size, colored),
    [appearance, color, size, colored],
  );
  const tiny = size < KOALA_STILL_BELOW;
  const shown: KoalaState = tiny ? "riposo" : state;
  const bare = size >= KOALA_BARE_FROM;
  const smiles = "smile" in KOALA_MOTION[shown];
  const { nose } = drawing;
  const eyes = KOALA_EYES.centers.map(([cx, cy], index) => (
    <g
      key={cx}
      className="koala-occhio"
      data-parte={index === 0 ? "occhio-sinistro" : "occhio-destro"}
    >
      <rect
        className="koala-quadro"
        x={cx - KOALA_EYES.side / 2}
        y={cy - KOALA_EYES.side / 2}
        width={KOALA_EYES.side}
        height={KOALA_EYES.side}
        rx={KOALA_EYES.radius}
        fill={KOALA_EYES.fill}
      />
      {smiles ? (
        <path
          className="koala-sorriso"
          d={koalaSmilePath(cx, cy)}
          fill="none"
          stroke={KOALA_EYES.fill}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : null}
    </g>
  ));
  return (
    <svg
      ref={svgRef}
      viewBox={KOALA_VIEWBOX}
      width={size}
      height={size}
      // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
      style={{ width: size, height: size }}
      className={["koala-face koala-segno rakazo-logo-avatar shrink-0", className]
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
      data-respira={size >= KOALA_BREATHES_FROM ? "" : undefined}
      data-ears={drawing.appearance.ears}
      data-nose={drawing.appearance.nose}
      data-fur={drawing.appearance.fur}
      data-color={color ?? KOALA_LOGO_BACKGROUND}
      data-vector-body="true"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {(tile ?? (!bare && !colored)) ? (
        <rect
          x={KOALA_TILE.x}
          y={KOALA_TILE.y}
          width={KOALA_TILE.size}
          height={KOALA_TILE.size}
          rx={KOALA_TILE.radius}
          fill={KOALA_LOGO_BACKGROUND}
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
              fill={KOALA_NOSE_LIGHT}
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
              stroke={KOALA_SLEEP_MARK}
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
              fill={index % 2 === 0 ? nose.top : KOALA_PARTY_DOT}
              style={{ "--koala-angolo": `${angle}deg` } as CSSProperties}
            />
          ))
        : null}
      {children}
    </svg>
  );
});
