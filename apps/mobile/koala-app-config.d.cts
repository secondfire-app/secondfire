import type { ConfigContext, ExpoConfig } from "expo/config";

export function withKoalaMobileConfig(
  projectRoot: string,
  configure: (context: ConfigContext, defaultBundleId?: string) => ExpoConfig,
): (context: ConfigContext) => ExpoConfig;
