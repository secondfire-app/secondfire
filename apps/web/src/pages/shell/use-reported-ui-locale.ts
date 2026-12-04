import { reportUiLocale } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useEffect, useRef } from "react";
import { activateUiLocale, getExplicitUiLocale, i18n } from "../../lib/locale/i18n";
import { normalizeUiLocale } from "../../lib/locale/ui-locale";
import type { createSpaceRpc } from "../../lib/query/rpc";
import { useEventListener } from "../../lib/use-event-listener";

/**
 * Adopts the account language unless the person chose one locally; only choices are reported. `saved` is
 * undefined until the bootstrap arrives, and on servers that predate it.
 */
export function useReportedUiLocale(
  rpc: ReturnType<typeof createSpaceRpc>,
  saved: string | null | undefined,
): void {
  const reported = useRef<{ locale: string; failed: boolean } | null>(null);
  const retry = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (saved === undefined) return;
    if (!getExplicitUiLocale() && saved) void activateUiLocale(normalizeUiLocale(saved));
    let listening = true;
    let reporting = false;
    const report = () => {
      // A different tab can choose a language while this tab still displays the account locale.
      const locale = getExplicitUiLocale();
      const last = reported.current;
      if (
        reporting ||
        !locale ||
        (last ? last.locale === locale && !last.failed : locale === saved)
      )
        return;
      reporting = true;
      const save = reportUiLocale(
        () => getExplicitUiLocale() ?? locale,
        (locale) => {
          if (!listening || !getExplicitUiLocale()) return Promise.resolve();
          const attempt = { locale, failed: false };
          reported.current = attempt;
          return rpc.preferences.update({ locale }).catch((error: unknown) => {
            attempt.failed = true;
            throw error;
          });
        },
      ).finally(() => {
        reporting = false;
        if (listening && getExplicitUiLocale() !== locale) report();
      });
      void bestEffort("save the reported UI locale", save);
    };
    retry.current = report;
    report();
    const unsubscribe = i18n.on("change", report);
    return () => {
      listening = false;
      retry.current = null;
      unsubscribe();
    };
  }, [rpc, saved]);
  // A failed save is retried when the connection or the user comes back.
  const retryReport = () => retry.current?.();
  useEventListener(window, "online", retryReport);
  useEventListener(window, "focus", retryReport);
}
