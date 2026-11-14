import { reportUiLocale } from "@rakazo/core";
import { useEffect, useRef } from "react";
import { activateUiLocale, getExplicitUiLocale, i18n } from "../../lib/i18n";
import type { createSpaceRpc } from "../../lib/rpc";
import { normalizeUiLocale } from "../../lib/ui-locale";

/**
 * Adopts the account language unless the person chose one locally; only choices are reported. `saved` is
 * undefined until the bootstrap arrives, and on servers that predate it.
 */
export function useReportedUiLocale(
  rpc: ReturnType<typeof createSpaceRpc>,
  saved: string | null | undefined,
): void {
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (saved === undefined) return;
    if (!getExplicitUiLocale() && saved) void activateUiLocale(normalizeUiLocale(saved));
    const report = () => {
      if (!getExplicitUiLocale()) return;
      // Lingui announces a change before the app records it, so read its own locale.
      const locale = i18n.locale;
      if (!locale || locale === (reported.current ?? saved)) return;
      reported.current = locale;
      void reportUiLocale(
        () => normalizeUiLocale(i18n.locale),
        (locale) => rpc.preferences.update({ locale }),
      ).catch(() => {});
    };
    report();
    return i18n.on("change", report);
  }, [rpc, saved]);
}
