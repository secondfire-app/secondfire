import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const mobileRoot = path.resolve(import.meta.dirname, "../..");
const { withSecondfireMobileConfig } = require(
  path.join(mobileRoot, "secondfire-app-config.cjs"),
) as {
  withSecondfireMobileConfig: (
    root: string,
    configure: (context: { config: Record<string, unknown> }) => Record<string, unknown>,
  ) => (context: { config: Record<string, unknown> }) => Record<string, unknown>;
};

const originalEnv = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
}

function detachedBaseConfig() {
  return {
    name: "Rakazo",
    slug: "rakazo",
    version: "1.0.32",
    runtimeVersion: { policy: "appVersion" },
    ios: { bundleIdentifier: "com.example.secondfire.personal" },
    updates: { enabled: false },
    locales: {},
    plugins: [],
  };
}

afterEach(restoreEnv);

describe("withKoalaMobileConfig OTA updates", () => {
  it("enables signed updates targeting secondfire.app with fingerprint runtimeVersion", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    process.env.RAKAZO_UPDATES_URL = "https://secondfire.app/api/mobile-updates/manifest";
    delete process.env.RAKAZO_UPDATES_CHANNEL;

    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    expect(result.runtimeVersion).toEqual({ policy: "fingerprint" });
    expect(result.updates).toEqual({
      enabled: true,
      url: "https://secondfire.app/api/mobile-updates/manifest",
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
      codeSigningCertificate: "./certs/certificate.pem",
      codeSigningMetadata: {
        keyid: "main",
        alg: "rsa-v1_5-sha256",
      },
      requestHeaders: {
        "expo-channel-name": "pilot",
      },
    });
  });

  it("supports a custom update channel", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    process.env.RAKAZO_UPDATES_URL = "https://secondfire.app/api/mobile-updates/manifest";
    process.env.RAKAZO_UPDATES_CHANNEL = "pilot-prova";

    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} }) as {
      updates: { requestHeaders: Record<string, string> };
    };

    expect(result.updates.requestHeaders["expo-channel-name"]).toBe("pilot-prova");
  });

  it("keeps updates disabled and runtimeVersion unchanged when RAKAZO_UPDATES_URL is unset", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    expect(result.updates).toEqual({ enabled: false });
    expect(result.runtimeVersion).toEqual({ policy: "appVersion" });
  });

  it("rejects non-HTTPS and upstream update URLs", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());

    for (const badUrl of [
      "http://secondfire.app/api/mobile-updates/manifest",
      "https://u.expo.dev/07f7eb04-45e3-47fe-9374-99a2f991131e",
      "https://rakazo.com/api/mobile-updates/manifest",
    ]) {
      process.env.RAKAZO_UPDATES_URL = badUrl;
      expect(() => configure({ config: {} })).toThrow();
    }
  });
});
