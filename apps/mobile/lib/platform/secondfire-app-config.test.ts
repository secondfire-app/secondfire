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
    configure: (
      context: { config: Record<string, unknown> },
      defaultBundleId?: string,
    ) => Record<string, unknown>,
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

describe("withSecondfireMobileConfig", () => {
  it("sets app.secondfire.mobile and keeps koalateam alongside secondfire schemes", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    let passedDefaultBundleId: string | undefined;
    const configure = withSecondfireMobileConfig(mobileRoot, (_ctx, defaultBundleId) => {
      passedDefaultBundleId = defaultBundleId;
      return {
        ...detachedBaseConfig(),
        ios: { bundleIdentifier: defaultBundleId },
        android: { package: "com.rakazo.app" },
      };
    });
    const result = configure({ config: {} }) as {
      ios: { bundleIdentifier: string; scheme: string[] };
      android: { package: string; scheme: string[] };
    };

    expect(passedDefaultBundleId).toBe("app.secondfire.mobile");
    expect(result.ios.bundleIdentifier).toBe("app.secondfire.mobile");
    expect(result.android.package).toBe("app.secondfire.mobile");
    expect(result.ios.scheme).toEqual(["secondfire", "koalateam"]);
    expect(result.android.scheme).toEqual(["secondfire", "koalateam"]);
  });

  it("carries the Secondfire release, which the store version does not tell", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    const configure = withSecondfireMobileConfig(mobileRoot, () => ({
      ...detachedBaseConfig(),
      extra: { iosAppGroup: "group.example" },
    }));
    const release = require(path.resolve(mobileRoot, "../desktop/package.json")).version;
    expect(configure({ config: {} }).extra).toEqual({
      iosAppGroup: "group.example",
      secondfireVersion: release,
    });
  });

  it("enables signed updates targeting secondfire.app with fingerprint runtimeVersion", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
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

  it("does not inherit an Expo update endpoint without a configured server", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    delete process.env.RAKAZO_UPDATES_URL;
    const configure = withSecondfireMobileConfig(mobileRoot, () => ({
      ...detachedBaseConfig(),
      updates: { url: "https://u.expo.dev/project" },
    }));
    expect(configure({ config: {} }).updates).toEqual({ enabled: false });
  });

  it("supports a custom update channel", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    process.env.RAKAZO_UPDATES_URL = "https://secondfire.app/api/mobile-updates/manifest";
    process.env.RAKAZO_UPDATES_CHANNEL = "pilot-prova";

    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} }) as {
      updates: { requestHeaders: Record<string, string> };
    };

    expect(result.updates.requestHeaders["expo-channel-name"]).toBe("pilot-prova");
  });

  it("keeps updates disabled and runtimeVersion unchanged when RAKAZO_UPDATES_URL is unset", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    expect(result.updates).toEqual({ enabled: false });
    expect(result.runtimeVersion).toEqual({ policy: "appVersion" });
  });

  it("rejects non-HTTPS and upstream update URLs", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    const configure = withSecondfireMobileConfig(mobileRoot, () => detachedBaseConfig());

    for (const badUrl of [
      "http://secondfire.app/api/mobile-updates/manifest",
      "https://u.expo.dev/07f7eb04-45e3-47fe-9374-99a2f991131e",
      "https://rakazo.com/api/mobile-updates/manifest",
      "https://u.expo.dev./manifest",
    ]) {
      process.env.RAKAZO_UPDATES_URL = badUrl;
      expect(() => configure({ config: {} })).toThrow();
    }
  });

  it("omits paid-only iOS capabilities when SECONDFIRE_IOS_PERSONAL_TEAM=1", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    process.env.SECONDFIRE_IOS_PERSONAL_TEAM = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    const configure = withSecondfireMobileConfig(mobileRoot, () => ({
      ...detachedBaseConfig(),
      ios: {
        bundleIdentifier: "com.example.secondfire.personal",
        entitlements: { "com.apple.developer.usernotifications.communication": true },
        associatedDomains: ["webcredentials:secondfire.app"],
        infoPlist: { UIBackgroundModes: ["voip", "audio", "remote-notification"] },
      },
      plugins: [
        "./plugins/with-share-extension",
        "./plugins/with-agent-notifications",
        "./plugins/with-app-intents",
        "./plugins/with-apple-watch",
        "expo-apple-authentication",
        ["expo-sharing", { ios: { enabled: true }, android: { enabled: true } }],
        ["expo-notifications", { icon: "./assets/notification-icon.png" }],
      ],
    }));

    const result = configure({ config: {} }) as {
      ios: Record<string, unknown> & { infoPlist: { UIBackgroundModes: string[] } };
      plugins: unknown[];
    };

    expect(result.ios.entitlements).toBeUndefined();
    expect(result.ios.icon).toBeUndefined();
    expect(result.ios.associatedDomains).toBeUndefined();
    expect(result.ios.infoPlist.UIBackgroundModes).toEqual(["audio"]);
    expect(result.plugins).toEqual([
      ["expo-sharing", { ios: { enabled: false }, android: { enabled: true } }],
      [
        "expo-notifications",
        {
          icon: "../../packages/secondfire-brand/assets/mobile/notification-icon.png",
          enableRemoteNotifications: false,
        },
      ],
    ]);
  });

  it("builds one signed target for TestFlight and leaves the encryption answer open", () => {
    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    process.env.SECONDFIRE_IOS_TESTFLIGHT = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    const configure = withSecondfireMobileConfig(mobileRoot, () => ({
      ...detachedBaseConfig(),
      ios: {
        bundleIdentifier: "com.example.secondfire.testflight",
        buildNumber: "1",
        config: { usesNonExemptEncryption: false },
        entitlements: { "com.apple.developer.usernotifications.communication": true },
        associatedDomains: ["webcredentials:secondfire.app"],
        infoPlist: { UIBackgroundModes: ["voip", "audio", "remote-notification"] },
      },
      plugins: [
        "./plugins/with-share-extension",
        "./plugins/with-agent-notifications",
        "./plugins/with-app-intents",
        "./plugins/with-apple-watch",
        ["expo-sharing", { ios: { enabled: true } }],
        ["expo-notifications", {}],
      ],
    }));

    for (const missing of ["", "0", "1.2.3.4", "12-beta"]) {
      process.env.SECONDFIRE_IOS_BUILD_NUMBER = missing;
      expect(() => configure({ config: {} })).toThrow(/SECONDFIRE_IOS_BUILD_NUMBER/);
    }

    process.env.SECONDFIRE_IOS_BUILD_NUMBER = "12.1";
    const result = configure({ config: {} }) as {
      ios: Record<string, unknown> & { infoPlist: { UIBackgroundModes: string[] } };
      updates: unknown;
      plugins: unknown[];
    };
    expect(result.ios).toMatchObject({
      buildNumber: "12.1",
      config: {},
      infoPlist: { UIBackgroundModes: ["audio"] },
    });
    expect(result.ios.associatedDomains).toBeUndefined();
    expect(result.ios.config).not.toHaveProperty("usesNonExemptEncryption");
    expect(result.ios.entitlements).toBeUndefined();
    expect(result.updates).toEqual({ enabled: false });
    expect(result.plugins).toEqual([
      ["expo-sharing", { ios: { enabled: false } }],
      ["expo-notifications", expect.objectContaining({ mode: "production" })],
    ]);

    process.env.SECONDFIRE_IOS_PERSONAL_TEAM = "1";
    expect(() => configure({ config: {} })).toThrow(/not both/);
  });
});
