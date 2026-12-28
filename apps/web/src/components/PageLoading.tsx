import { useLingui } from "@lingui/react/macro";
import { SecondfireLogo } from "@secondfire/secondfire-brand/web"; // SECONDFIRE: brand
import { Spinner } from "@secondfire/ui-web";

/** A whole-page wait. The spinner fades in late, so a quick load paints nothing in between. */
export function PageLoading(props: React.ComponentPropsWithoutRef<"div">) {
  const { t } = useLingui();
  return (
    <div className="grid h-full place-items-center bg-background" {...props}>
      <span className="animate-in fade-in-0 fill-mode-both delay-500 duration-300 motion-reduce:animate-none">
        {/* SECONDFIRE: brand */}
        {(import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT) ? (
          <SecondfireLogo size={48} loading label={t`Loading…`} />
        ) : (
          <Spinner
            className="size-5 text-muted-foreground motion-reduce:animate-none"
            aria-label={t`Loading…`}
          />
        )}
      </span>
    </div>
  );
}
