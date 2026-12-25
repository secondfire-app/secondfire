import Constants from "expo-constants";

/**
 * The store version stays the same across Secondfire releases, so the release the running code
 * comes from goes first: `Secondfire 0.42.0 · 1.0.33 (1)`.
 */
export function withSecondfireVersion(storeLabel: string | null): string | null {
  const release: unknown = Constants.expoConfig?.extra?.secondfireVersion;
  if (typeof release !== "string" || !release) return storeLabel;
  return [`Secondfire ${release}`, storeLabel].filter(Boolean).join(" · ");
}
