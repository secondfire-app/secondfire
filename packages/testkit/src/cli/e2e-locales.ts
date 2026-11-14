/** Ordinary e2e selectors use English; the default-language spec must exercise the product default. */
export function e2eLocaleRuns(
  spec?: string,
  filtered = false,
): Array<{ spec: string | undefined; defaultLocale: string }> {
  const italian = { spec: "italian-locale.spec.ts", defaultLocale: "" };
  if (spec?.includes("italian-locale")) return [{ ...italian, spec }];
  const english = { spec, defaultLocale: "en" };
  // Filtered/sharded English runs keep their existing selection; Italian can be requested by spec.
  return spec || filtered ? [english] : [english, italian];
}
