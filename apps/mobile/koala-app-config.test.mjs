import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { withKoalaMobileConfig } = require("./koala-app-config.cjs");

const mobileRoot = path.dirname(fileURLToPath(import.meta.url));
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
    ios: { bundleIdentifier: "com.example.secondfire.personal" },
    updates: { enabled: false },
    locales: {},
    plugins: [],
  };
}

afterEach(restoreEnv);

describe("withKoalaMobileConfig OTA updates", () => {
  it("enables signed updates targeting secondfire.app when RAKAZO_UPDATES_URL is set", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    process.env.RAKAZO_UPDATES_URL = "https://secondfire.app/api/mobile-updates/manifest";
    delete process.env.RAKAZO_UPDATES_CHANNEL;

    const configure = withKoalaMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    assert.deepEqual(result.updates, {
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

    const configure = withKoalaMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    assert.equal(result.updates.requestHeaders["expo-channel-name"], "pilot-prova");
  });

  it("keeps updates disabled when RAKAZO_UPDATES_URL is not set", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    delete process.env.RAKAZO_UPDATES_URL;

    const configure = withKoalaMobileConfig(mobileRoot, () => detachedBaseConfig());
    const result = configure({ config: {} });

    assert.deepEqual(result.updates, { enabled: false });
  });

  it("rejects non-HTTPS and upstream update URLs", () => {
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    const configure = withKoalaMobileConfig(mobileRoot, () => detachedBaseConfig());

    for (const badUrl of [
      "http://secondfire.app/api/mobile-updates/manifest",
      "https://u.expo.dev/07f7eb04-45e3-47fe-9374-99a2f991131e",
      "https://rakazo.com/api/mobile-updates/manifest",
    ]) {
      process.env.RAKAZO_UPDATES_URL = badUrl;
      assert.throws(() => configure({ config: {} }));
    }
  });
});
