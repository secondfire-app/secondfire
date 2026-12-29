import type { PhoneOpeningLanguage } from "./secondfire-phone-opening.prompt.js";
import { PHONE_OPENING_LANGUAGES } from "./secondfire-phone-opening.prompt.js";

const DEFAULT_LANGUAGE = "it";

const wordsOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/\p{L}+/gu) ?? [];

/** What a language is called in Italian, in English and in itself, with its code. */
const NAMES = new Map(
  PHONE_OPENING_LANGUAGES.flatMap((code) =>
    [
      code,
      ...PHONE_OPENING_LANGUAGES.flatMap((shown) =>
        wordsOf(new Intl.DisplayNames(shown, { type: "language" }).of(code) ?? ""),
      ),
    ].map((name) => [name, code] as const),
  ),
);

/**
 * The language of a call: the one its request names, or else the owner's. Undefined when that is
 * a language without a checked introduction, so the call must not be placed.
 */
export function phoneLanguage(
  name: string | null | undefined,
  locale?: string | null,
): PhoneOpeningLanguage | undefined {
  const named = wordsOf(name ?? "");
  if (named.length) {
    const codes = new Set(named.flatMap((word) => NAMES.get(word) ?? []));
    return codes.size === 1 ? [...codes][0] : undefined;
  }
  const own = locale?.split("-")[0]?.toLowerCase();
  return own ? PHONE_OPENING_LANGUAGES.find((code) => code === own) : DEFAULT_LANGUAGE;
}
