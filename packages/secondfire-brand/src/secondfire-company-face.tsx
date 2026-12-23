import type { Ref } from "react";
import { useCallback, useEffect, useImperativeHandle, useRef } from "react";
import {
  SECONDFIRE_COMPANY_GLASSES as GLASSES,
  SECONDFIRE_COMPANY_GLASSES_SMALL as SMALL_GLASSES,
  secondfireCompanyFur as secondfireCompanyFurFor,
} from "./secondfire-company-glasses.js";
import { SecondfireFace } from "./secondfire-face.js";
import { SECONDFIRE_COLORLESS_FUR, SECONDFIRE_PLAIN_BELOW } from "./secondfire-forms.js";
import "./secondfire-company-face.css";

/**
 * Koala fork, koala dell'azienda (21/11/2026), bozza di Leonardo `grafica/koala-azienda/v2` and
 * decision of the owner: the company's koala is an agent's koala in the company's color, without a
 * tile, always wearing the brand's sunglasses («come fosse il boss»); agents never wear any.
 * «Senza colore» gives the neutral grey fur. The glasses are Leonardo's polygons on the koala's
 * grid: `occhiali.svg` from 28 px, `occhiali-piccoli.svg` below (the same threshold as the plain
 * koala). `play()` runs the «emoticon» once: the glasses slide down the nose, the eyes peek left
 * and right over the frame, the glasses go back up (1.8 s); never in a loop, never with reduced
 * motion (secondfire-company-face.css).
 */
/** The palette's white is «Senza colore»: the neutral grey fur. */
export function secondfireCompanyFur(color: string | undefined) {
  return secondfireCompanyFurFor(color, SECONDFIRE_COLORLESS_FUR);
}

type SecondfireCompanyFaceHandle = { play: () => void };

export function SecondfireCompanyFace({
  color,
  size,
  label,
  className,
  playOnMount = false,
  handle,
}: {
  color?: string;
  size: number;
  label?: string;
  className?: string;
  /** Runs the emoticon once, 0.4 s after it appears (the app's opening). */
  playOnMount?: boolean;
  handle?: Ref<SecondfireCompanyFaceHandle>;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const play = useCallback(() => {
    const node = svg.current;
    if (!node) return;
    node.classList.remove("parte");
    // Reading the layout restarts the animation when it already ran.
    void node.getBoundingClientRect();
    node.classList.add("parte");
  }, []);
  useImperativeHandle(handle, () => ({ play }), [play]);
  useEffect(() => {
    const node = svg.current;
    if (!node) return;
    const done = (event: AnimationEvent) => {
      if (event.animationName === "kb-occhiali") node.classList.remove("parte");
    };
    node.addEventListener("animationend", done);
    const timer = playOnMount ? setTimeout(play, 400) : undefined;
    return () => {
      node.removeEventListener("animationend", done);
      if (timer) clearTimeout(timer);
    };
  }, [play, playOnMount]);
  const parts = size < SECONDFIRE_PLAIN_BELOW ? SMALL_GLASSES : GLASSES;
  return (
    <SecondfireFace
      color={secondfireCompanyFur(color)}
      size={size}
      tile={false}
      label={label}
      svgRef={svg}
      className={["koala-boss", className].filter(Boolean).join(" ")}
      eyesClassName="kb-occhi"
    >
      <g className="kb-occhiali" data-koala-glasses={parts === GLASSES ? "" : "piccoli"}>
        {parts.map((part) => (
          <polygon
            key={part.points}
            points={part.points}
            fill={part.fill}
            stroke={part.fill}
            strokeWidth="0.3"
            strokeLinejoin="round"
            opacity={part.opacity}
          />
        ))}
      </g>
    </SecondfireFace>
  );
}
