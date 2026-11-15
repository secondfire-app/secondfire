import { reportUiLocale } from "@rakazo/core";
import { rpc } from "./api";
import { getActiveUiLocale, getExplicitUiLocale } from "./i18n";
import { localeScope } from "./koala-locale-scope";

/** Report only the language choice of the session that began the operation. */
export function reportCurrentUiLocale(generation: number): Promise<void> {
  return reportUiLocale(
    () => getExplicitUiLocale() ?? getActiveUiLocale(),
    (locale) =>
      generation === localeScope.generation() && localeScope.key()
        ? rpc("preferences/update", { locale })
        : Promise.resolve(),
  );
}
