import { symbolColors, symbolCuts, symbolTransform } from "./secondfire-symbol.js";
import "./secondfire-logo.css";

const light = new URL("../assets/wordmark.svg", import.meta.url).href;
const dark = new URL("../assets/wordmark-dark.svg", import.meta.url).href;

/** The flame of the logo by itself, in the color of the text around it. */
export function SecondfireMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
      {symbolCuts.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

export function SecondfireLogo({
  size,
  label,
  className,
  wordmark,
  loading,
}: {
  size: number;
  label?: string;
  className?: string;
  wordmark?: boolean;
  loading?: boolean;
}) {
  if (wordmark) {
    const height = Math.max(28, Math.min(44, size));
    return (
      <span className={className} style={{ width: (height * 908.5) / 156, maxWidth: "100%" }}>
        <img
          className="secondfire-light"
          width="909"
          height="156"
          src={light}
          alt={label ?? "Secondfire"}
        />
        <img
          className="secondfire-dark"
          width="909"
          height="156"
          src={dark}
          alt={label ?? "Secondfire"}
        />
      </span>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      className={className}
      viewBox="0 0 64 64"
      aria-hidden={label ? undefined : true}
      role={label ? (loading ? "status" : "img") : undefined}
      aria-label={label}
    >
      <rect width="64" height="64" rx="14" fill={symbolColors.blue} />
      <g
        transform={symbolTransform}
        fill={symbolColors.ink}
        className={loading ? "secondfire-loading" : undefined}
      >
        {symbolCuts.map((d) => (
          <path d={d} key={d} />
        ))}
      </g>
    </svg>
  );
}
