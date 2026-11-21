import { Trans, useLingui } from "@lingui/react/macro";
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { KoalaCompanyFace, koalaCompanyFur, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/** Leonardo's order of the eleven swatches (bozza koala-azienda v2). */
export const KOALA_COMPANY_COLOR_ORDER = [
  "cyan",
  "blue",
  "violet",
  "magenta",
  "red",
  "orange",
  "yellow",
  "green",
  "brown",
  "gray",
  "white",
] as const;

export function useKoalaCompanyColorNames(): Record<string, string> {
  const { t } = useLingui();
  return {
    cyan: t({ message: "Turquoise", context: "Koala company color" }),
    blue: t({ message: "Blue", context: "Koala company color" }),
    violet: t({ message: "Violet", context: "Koala company color" }),
    magenta: t({ message: "Pink", context: "Koala company color" }),
    red: t({ message: "Red", context: "Koala company color" }),
    orange: t({ message: "Orange", context: "Koala company color" }),
    yellow: t({ message: "Gold", context: "Koala company color" }),
    green: t({ message: "Green", context: "Koala company color" }),
    brown: t({ message: "Brown", context: "Koala company color" }),
    gray: t({ message: "Grey", context: "Koala company color" }),
    white: t({ message: "No color", context: "Koala company color" }),
  };
}

/**
 * Koala fork, koala dell'azienda (21/11/2026), bozza di Leonardo `grafica/koala-azienda/v2` 4 e 5:
 * in the space's settings the owner and the administrators choose the color of the company's
 * koala, with a live preview of the koala and of the pill at the top. The sunglasses stay.
 */
export function KoalaCompanyLookSettings({ name }: { name: string }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const look = useQuery(queries.koalaSpaceLook.list.queryOptions());
  const names = useKoalaCompanyColorNames();
  if (!look.data?.canEdit) return null;
  const color = look.data.color;
  const chosen = BOT_COLOR_LIST.find((option) => option.hex.toUpperCase() === color.toUpperCase());
  const choose = (hex: string) =>
    void rpc.koalaSpaceLook
      .set({ color: hex })
      .then(() => client.invalidateQueries({ queryKey: queries.koalaSpaceLook.key() }))
      .catch(() => toast.error(t`Could not change the koala's color.`));
  const chosenName = chosen ? names[chosen.id] : "";
  return (
    <section
      data-koala-company-look=""
      aria-label={t`Company koala`}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start"
    >
      <div className="flex flex-col items-center gap-3 rounded-3xl bg-background px-4 py-8 text-center">
        <KoalaCompanyFace size={112} color={color} label={t`Company koala`} />
        {/* The company's name under its koala, between heading1 (26) and display (32). */}
        {/* off-scale: Leonardo's draft «koala dell'azienda» (azienda.html, .ritratto h1) asks 28/34. */}
        <p className="font-bold text-[28px] leading-[34px]">{name}</p>
        <p className="text-muted-foreground">
          <Trans>This is how it shows at the top of the sidebar</Trans>
        </p>
        <span className="flex max-w-full items-center gap-2 rounded-full bg-background px-4 py-2 font-semibold shadow-md ring-1 ring-border">
          <KoalaCompanyFace size={28} color={color} />
          <span className="truncate">{name}</span>
          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="px-3 text-label text-muted-foreground">
          <Trans>Koala color</Trans>
        </h3>
        <div
          role="radiogroup"
          aria-label={t`Koala color`}
          className="grid grid-cols-6 justify-items-center gap-y-3 rounded-3xl bg-background px-3 py-4"
        >
          {KOALA_COMPANY_COLOR_ORDER.map((id) => {
            const option = BOT_COLOR_LIST.find((item) => item.id === id);
            if (!option) return null;
            const selected = option.id === chosen?.id;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a swatch of a color picker.
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={names[option.id]}
                title={names[option.id]}
                onClick={() => !selected && choose(option.hex)}
                className="grid size-12 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span
                  className="size-9 rounded-full border border-black/10 outline-offset-[3px] aria-checked:outline-2"
                  style={{
                    backgroundColor: koalaCompanyFur(option.hex),
                    outline: selected ? "3px solid var(--foreground)" : undefined,
                  }}
                />
              </button>
            );
          })}
        </div>
        <p className="px-3 text-body-sm text-muted-foreground">
          {chosenName ? `${chosenName}. ` : ""}
          <Trans>
            The sunglasses always stay: they are the company's mark, agents never wear them.
          </Trans>
        </p>
      </div>
    </section>
  );
}
