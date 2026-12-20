import type { Language } from "./copy";

export const example = { current: 48_000, proposed: 12_000 } as const;

export function parseCost(input: string, language: Language) {
  const value = input.trim();
  const grouped = language === "it" ? /^\d{1,3}(?:\.\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/;
  if (!/^\d+$/.test(value) && !grouped.test(value)) return;
  const amount = Number(value.replace(/[.,]/g, ""));
  if (amount <= 999_999_999) return amount;
}

export function estimate(current: number, proposed: number, language: Language) {
  const locale = language === "it" ? "it-IT" : "en-GB";
  const grouping = new Intl.NumberFormat(locale, { useGrouping: true });
  const euros = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    useGrouping: true,
  });
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
    useGrouping: true,
  });
  const change = current - proposed;
  const fraction = Math.abs(change) / current;
  // Rounding must not turn a small change into zero or a partial saving into a full one.
  const rate =
    fraction > 0 && fraction < 0.001
      ? `<${percent.format(0.001)}`
      : change > 0 && proposed > 0 && fraction > 0.999
        ? `>${percent.format(0.999)}`
        : percent.format(fraction);
  const ceiling = Math.max(current, proposed);
  return {
    entry: { current: grouping.format(current), proposed: grouping.format(proposed) },
    current: euros.format(current),
    proposed: euros.format(proposed),
    value: euros.format(Math.abs(change)),
    rate,
    direction: change > 0 ? "less" : change < 0 ? "more" : "same",
    scale: { current: current / ceiling, proposed: proposed / ceiling },
  } as const;
}
