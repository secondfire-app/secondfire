import { SecondfireLogo } from "@secondfire/secondfire-brand/web";

// Keep progress below the chat controls and let translated titles wrap on small screens.
export const updateLayout =
  (import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT)
    ? "top-14 w-max max-w-[calc(100vw-1.5rem)] sm:top-12 [&>button]:wrap-anywhere [&>button]:text-balance [&>button]:whitespace-normal"
    : "top-3";

export function SecondfireLoading({ label, elapsed }: { label: string; elapsed: string }) {
  return (
    <>
      <SecondfireLogo size={24} loading />
      <span role="status" className="text-body font-medium">
        {label}
      </span>
      <span className="font-mono text-label tabular-nums text-muted-foreground">{elapsed}</span>
    </>
  );
}
