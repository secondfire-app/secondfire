import { t } from "@lingui/core/macro";
import Constants from "expo-constants";

// Expo reads the active update's expoClient config, or the embedded config on first launch.
export function withSecondfireVersion(version: string | null) {
  const release: unknown = Constants.expoConfig?.extra?.secondfireVersion;
  if (typeof release !== "string" || !release.trim()) {
    return { releaseLabel: null, nativeLabel: version };
  }
  return {
    releaseLabel: `Secondfire ${release.trim()}`,
    nativeLabel: version ? t`App ${version}` : null,
  };
}
