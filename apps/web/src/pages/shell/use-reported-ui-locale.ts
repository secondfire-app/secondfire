import { reportUiLocale } from "@rakazo/core";
import { useEffect, useRef } from "react";
import { adoptAccountUiLocale, getExplicitUiLocale, i18n } from "../../lib/i18n";
import { localeScope } from "../../lib/koala-locale-scope";
import type { createSpaceRpc } from "../../lib/rpc";

/**
 * Adopts the account language unless the person chose one locally; only choices are reported. `saved` is
 * undefined until the bootstrap arrives, and on servers that predate it.
 */
export function useReportedUiLocale(
  rpc: ReturnType<typeof createSpaceRpc>,
  saved: string | null | undefined,
  userId: string | undefined,
): void {
  const reported = useRef<string | null>(null);
  const adopted = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    if (saved === undefined) return;
    const generation = localeScope.generation();
    if (adopted.current !== userId) {
      adopted.current = userId;
      reported.current = null;
      void adoptAccountUiLocale(saved);
    } else if (!getExplicitUiLocale() && saved) {
      void adoptAccountUiLocale(saved);
    }
    let listening = true;
    let reporting = false;
    const report = () => {
      // A different tab can choose a language while this tab still displays the account locale.
      const locale = getExplicitUiLocale();
      if (reporting || !locale || locale === (reported.current ?? saved)) return;
      reporting = true;
      void reportUiLocale(
        () => getExplicitUiLocale() ?? locale,
        (locale) => {
          if (!listening || generation !== localeScope.generation() || !getExplicitUiLocale())
            return Promise.resolve();
          reported.current = locale;
          return rpc.preferences.update({ locale });
        },
      )
        .catch(() => {})
        .finally(() => {
          reporting = false;
          if (listening) report();
        });
    };
    report();
    const unsubscribe = i18n.on("change", report);
    return () => {
      listening = false;
      unsubscribe();
    };
  }, [rpc, saved, userId]);
}
