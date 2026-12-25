import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const fingerprintConfig = require(
  path.resolve(import.meta.dirname, "../../fingerprint.config.cjs"),
) as {
  stripCodeComments: (source: string) => string;
  normalizeExpoConfigForIos: (rawJson: string) => string;
};

type PublishUpdateModule = {
  assertMatchingRuntimeVersion: (input: {
    runtimeVersion: string;
    expectedRuntimeVersion?: string;
    installedRuntimeVersion?: {
      runtimeVersion: string;
      personalTeam?: boolean;
      source?: string;
    } | null;
    allowNewRuntimeVersion?: boolean;
    platform?: string;
    channel?: string;
    bundleId?: string;
    installedRuntimeDir?: string;
  }) => void;
  assertValidRuntimeFingerprint: (value: unknown, label?: string) => string;
  buildPilotExportEnv: (input: {
    baseUrl: string;
    channel: string;
    bundleId?: string;
    xcodeEnvPath?: string;
    baseEnv?: Record<string, string | undefined>;
  }) => Record<string, string>;
  buildRollbackRelease: (input: Record<string, unknown>) => {
    id: string;
    release: string;
    previousRelease: string | null;
    releaseDir: string;
    pointerPath: string;
  };
  buildRollbackToEmbeddedDirective: (input: Record<string, unknown>) => {
    release: string;
    releaseDir: string;
    pointerPath: string;
  };
  buildSignedRelease: (input: Record<string, unknown>) => {
    id: string;
    release: string;
    releaseDir: string;
    pointerPath: string;
  };
  parseArgs: (argv: string[]) => {
    keepReleases: number;
    expectedRuntimeVersion?: string;
    allowNewRuntimeVersion: boolean;
    installedRuntimeDir: string;
    recordInstalled?: string;
    personalTeam: boolean;
  };
  parseKeepCount: (raw: unknown) => number;
  pruneStagingReleases: (runtimeDir: string, activeRelease: string, keep?: number) => string[];
  readAppBundleFingerprint: (appPath: string) => {
    runtimeVersion: string;
    fingerprintPath: string;
  };
  readInstalledRuntimeVersion: (input: {
    installedRuntimeDir: string;
    platform?: string;
    channel?: string;
    bundleId: string;
  }) => { runtimeVersion: string; personalTeam: boolean; source: string } | null;
  recordInstalledRuntimeVersion: (input: {
    appPath: string;
    installedRuntimeDir: string;
    platform?: string;
    channel?: string;
    bundleId: string;
    personalTeam?: boolean;
    now?: Date;
  }) => {
    runtimeVersion: string;
    personalTeam: boolean;
    recordPath: string;
    fingerprintPath: string;
  };
  selectReleasesToPrune: (releaseNames: string[], activeRelease: string, keep?: number) => string[];
  validateBaseUrl: (rawUrl: string) => string;
  verifyManifestSignature: (
    manifestBytes: Buffer,
    signatureHeader: string,
    certificatePem: string,
    expectedKeyId?: string,
  ) => boolean;
};

const {
  assertMatchingRuntimeVersion,
  assertValidRuntimeFingerprint,
  buildPilotExportEnv,
  buildRollbackRelease,
  buildRollbackToEmbeddedDirective,
  buildSignedRelease,
  parseArgs,
  parseKeepCount,
  pruneStagingReleases,
  readAppBundleFingerprint,
  readInstalledRuntimeVersion,
  recordInstalledRuntimeVersion,
  selectReleasesToPrune,
  validateBaseUrl,
  verifyManifestSignature,
} = (await import("../../scripts/publish-update.mjs" as string)) as PublishUpdateModule;

const tempDirs: string[] = [];

function makeTempDir(prefix = "publish-update-test-"): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function generateTestCert(dir: string) {
  const keyPath = path.join(dir, "private-key.pem");
  const certPath = path.join(dir, "certificate.pem");
  const cnfPath = path.join(dir, "codesign.cnf");
  writeFileSync(
    cnfPath,
    [
      "[ req ]",
      "default_bits = 2048",
      "distinguished_name = dn",
      "x509_extensions = ext",
      "prompt = no",
      "[ dn ]",
      "CN = Secondfire Test",
      "[ ext ]",
      "basicConstraints = critical, CA:FALSE",
      "keyUsage = critical, digitalSignature",
      "extendedKeyUsage = critical, codeSigning",
    ].join("\n"),
    "utf8",
  );
  execFileSync("openssl", ["genrsa", "-out", keyPath, "2048"], { stdio: "ignore" });
  chmodSync(keyPath, 0o600);
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-new",
      "-nodes",
      "-key",
      keyPath,
      "-sha256",
      "-days",
      "30",
      "-out",
      certPath,
      "-config",
      cnfPath,
    ],
    { stdio: "ignore" },
  );
  return { keyPath, certPath };
}

function makeFakeExport(dir: string) {
  mkdirSync(path.join(dir, "_expo/static/js/ios"), { recursive: true });
  mkdirSync(path.join(dir, "assets"), { recursive: true });
  writeFileSync(
    path.join(dir, "_expo/static/js/ios/entry-abc.hbc"),
    "console.log('secondfire');\n",
  );
  writeFileSync(path.join(dir, "assets/icon-123"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(
    path.join(dir, "metadata.json"),
    JSON.stringify({
      version: 0,
      bundler: "metro",
      fileMetadata: {
        ios: {
          bundle: "_expo/static/js/ios/entry-abc.hbc",
          assets: [{ path: "assets/icon-123", ext: "png" }],
        },
      },
    }),
  );
}

const sampleExpoClient = {
  name: "Secondfire",
  slug: "rakazo",
  version: "1.0.32",
  ios: { bundleIdentifier: "com.example.secondfire.personal" },
  extra: {
    supportsRTL: true,
    passkeyRpIds: ["secondfire.app"],
    iosAppGroup: "group.com.example.secondfire.personal",
  },
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("publish-update script", () => {
  it("builds a signed Expo Updates v1 release preserving extra.passkeyRpIds and extra.iosAppGroup", () => {
    const root = makeTempDir();
    const { keyPath, certPath } = generateTestCert(root);
    const exportDir = path.join(root, "dist");
    const outputDir = path.join(root, "staging");
    makeFakeExport(exportDir);

    const release = buildSignedRelease({
      exportDir,
      outputDir,
      platform: "ios",
      channel: "pilot",
      runtimeVersion: "fp-1234abcd",
      expoClient: sampleExpoClient,
      baseUrl: "https://secondfire.app",
      privateKeyPath: keyPath,
      certificatePath: certPath,
      now: new Date("2026-12-20T10:15:00.000Z"),
    });

    const manifestBytes = readFileSync(path.join(release.releaseDir, "manifest.json"));
    const signatureHeader = readFileSync(
      path.join(release.releaseDir, "manifest.sig"),
      "utf8",
    ).trim();
    const certPem = readFileSync(certPath, "utf8");

    expect(verifyManifestSignature(manifestBytes, signatureHeader, certPem, "main")).toBe(true);

    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    expect(manifest.runtimeVersion).toBe("fp-1234abcd");
    expect(manifest.launchAsset.fileExtension).toBeUndefined();
    expect(manifest.launchAsset.url).toMatch(
      /^https:\/\/secondfire\.app\/downloads\/mobile\/pilot\/ios\/fp-1234abcd\/2026-12-20T10-15-00-000Z-[a-f0-9]{8}\/_expo\/static\/js\/ios\/entry-abc\.hbc$/,
    );
    expect(manifest.extra.expoClient.extra.passkeyRpIds).toEqual(["secondfire.app"]);
    expect(manifest.extra.expoClient.extra.iosAppGroup).toBe(
      "group.com.example.secondfire.personal",
    );
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.assets[0].fileExtension).toBe(".png");
    expect(manifest.assets[0].contentType).toBe("image/png");

    const pointer = JSON.parse(readFileSync(release.pointerPath, "utf8"));
    expect(pointer.release).toBe(release.release);
    expect(pointer.id).toBe(release.id);
  });

  it("reads RAKAZO_IOS_BUNDLE_ID from .xcode.env.local and fails when missing", () => {
    const root = makeTempDir();
    const xcodeEnv = path.join(root, ".xcode.env.local");
    writeFileSync(
      xcodeEnv,
      "export RAKAZO_IOS_BUNDLE_ID=com.example.secondfire.personal\nexport EXPO_PUBLIC_API_URL=https://secondfire.app\n",
      "utf8",
    );

    const env = buildPilotExportEnv({
      baseUrl: "https://secondfire.app",
      channel: "pilot",
      xcodeEnvPath: xcodeEnv,
      baseEnv: {},
    });
    expect(env.RAKAZO_IOS_BUNDLE_ID).toBe("com.example.secondfire.personal");
    expect(env.EXPO_PUBLIC_API_URL).toBe("https://secondfire.app");
    expect(env.RAKAZO_UPDATES_URL).toBe("https://secondfire.app/api/mobile-updates/manifest");

    expect(() =>
      buildPilotExportEnv({
        baseUrl: "https://secondfire.app",
        channel: "pilot",
        xcodeEnvPath: path.join(root, "missing.env"),
        baseEnv: {},
      }),
    ).toThrow(/RAKAZO_IOS_BUNDLE_ID/);
  });

  it("exports the bundle with the preset's image default and pilot flags over stale shell or Xcode values", () => {
    const root = makeTempDir();
    const xcodeEnv = path.join(root, ".xcode.env.local");
    writeFileSync(
      xcodeEnv,
      "export RAKAZO_IOS_BUNDLE_ID=com.example.secondfire.personal\nexport EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES=on\n",
      "utf8",
    );
    const env = buildPilotExportEnv({
      baseUrl: "https://secondfire.app",
      channel: "pilot",
      xcodeEnvPath: xcodeEnv,
      baseEnv: { EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES: "on" },
    });
    expect(env.EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES).toBe("off");
    expect(env.EXPO_PUBLIC_SECONDFIRE_PILOT).toBe("1");
    expect(env.EXPO_PUBLIC_KOALA_PILOT).toBe("1");

    // EAS cannot load a shell file, so its build profiles must agree with the preset.
    const eas = JSON.parse(readFileSync(path.join(import.meta.dirname, "../../eas.json"), "utf8"));
    const profileEnv = (name: string): Record<string, string> => {
      const profile = eas.build[name];
      return { ...(profile.extends ? profileEnv(profile.extends) : {}), ...profile.env };
    };
    for (const name of Object.keys(eas.build)) {
      expect(profileEnv(name).EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES, name).toBe(
        env.EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES,
      );
    }
  });

  it("re-publishes a previous release on rollback with a new update id and valid signature", () => {
    const root = makeTempDir();
    const { keyPath, certPath } = generateTestCert(root);
    const exportDir = path.join(root, "dist");
    const outputDir = path.join(root, "staging");
    makeFakeExport(exportDir);

    const first = buildSignedRelease({
      exportDir,
      outputDir,
      platform: "ios",
      channel: "pilot",
      runtimeVersion: "fp-1234abcd",
      expoClient: sampleExpoClient,
      baseUrl: "https://secondfire.app",
      privateKeyPath: keyPath,
      certificatePath: certPath,
      now: new Date("2026-12-20T10:00:00.000Z"),
    });

    const rolledBack = buildRollbackRelease({
      sourceReleaseDir: first.releaseDir,
      outputDir,
      platform: "ios",
      channel: "pilot",
      runtimeVersion: "fp-1234abcd",
      baseUrl: "https://secondfire.app",
      privateKeyPath: keyPath,
      certificatePath: certPath,
      now: new Date("2026-12-20T11:00:00.000Z"),
    });

    expect(rolledBack.id).not.toBe(first.id);
    expect(rolledBack.release).not.toBe(first.release);
    expect(rolledBack.previousRelease).toBe(first.release);

    const manifestBytes = readFileSync(path.join(rolledBack.releaseDir, "manifest.json"));
    const signatureHeader = readFileSync(
      path.join(rolledBack.releaseDir, "manifest.sig"),
      "utf8",
    ).trim();
    expect(
      verifyManifestSignature(
        manifestBytes,
        signatureHeader,
        readFileSync(certPath, "utf8"),
        "main",
      ),
    ).toBe(true);
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    expect(manifest.launchAsset.url).toContain(rolledBack.release);
    expect(manifest.extra.expoClient.extra.passkeyRpIds).toEqual(["secondfire.app"]);
  });

  it("builds and signs a rollBackToEmbedded directive", () => {
    const root = makeTempDir();
    const { keyPath, certPath } = generateTestCert(root);
    const outputDir = path.join(root, "staging");

    const directive = buildRollbackToEmbeddedDirective({
      outputDir,
      platform: "ios",
      channel: "pilot",
      runtimeVersion: "fp-1234abcd",
      baseUrl: "https://secondfire.app",
      privateKeyPath: keyPath,
      certificatePath: certPath,
      now: new Date("2026-12-20T12:00:00.000Z"),
    });

    const directiveBytes = readFileSync(path.join(directive.releaseDir, "directive.json"));
    const signatureHeader = readFileSync(
      path.join(directive.releaseDir, "directive.sig"),
      "utf8",
    ).trim();
    expect(
      verifyManifestSignature(
        directiveBytes,
        signatureHeader,
        readFileSync(certPath, "utf8"),
        "main",
      ),
    ).toBe(true);

    expect(JSON.parse(directiveBytes.toString("utf8"))).toEqual({
      type: "rollBackToEmbedded",
      parameters: { commitTime: "2026-12-20T12:00:00.000Z" },
    });

    const pointer = JSON.parse(readFileSync(directive.pointerPath, "utf8"));
    expect(pointer.kind).toBe("directive");
    expect(pointer.directive).toBe("rollBackToEmbedded");
    expect(pointer.release).toBe(directive.release);
    expect(directive.release).toMatch(/^2026-12-20T12-00-00-000Z-[a-f0-9]{8}-rollback$/);
  });

  it("rejects non-numeric or non-positive --keep values and sorts rollback dirs by timestamp", () => {
    for (const bad of ["abc", "0", "-1", "1.5", "", "10abc"]) {
      expect(() => parseKeepCount(bad)).toThrow(/--keep/);
      expect(() => parseArgs(["--keep", bad])).toThrow(/--keep/);
    }
    expect(parseArgs(["--keep", "5"]).keepReleases).toBe(5);

    for (const bad of [Number.NaN, 0, -2, 1.5]) {
      expect(() =>
        selectReleasesToPrune(["2026-12-20T00-00-00Z"], "2026-12-20T00-00-00Z", bad),
      ).toThrow(/keep/i);
    }

    const mixed = [
      "rollback-2026-12-01T00-00-00Z-aaaa1111",
      "2026-12-02T00-00-00Z-bbbb2222-rollback",
      "2026-12-03T00-00-00Z-cccc3333",
      "2026-12-04T00-00-00Z-dddd4444",
    ];
    expect(selectReleasesToPrune(mixed, "2026-12-04T00-00-00Z-dddd4444", 2)).toEqual([
      "2026-12-02T00-00-00Z-bbbb2222-rollback",
      "rollback-2026-12-01T00-00-00Z-aaaa1111",
    ]);
  });

  it("rejects upstream/non-HTTPS domains and prunes staging directories beyond the newest 10", () => {
    expect(() => validateBaseUrl("https://rakazo.com")).toThrow();
    expect(() => validateBaseUrl("https://u.expo.dev")).toThrow();
    expect(() => validateBaseUrl("http://secondfire.app")).toThrow();
    expect(validateBaseUrl("https://secondfire.app/")).toBe("https://secondfire.app");

    const releases = Array.from(
      { length: 12 },
      (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}T00-00-00Z`,
    );
    const oldest = releases[0] ?? "";
    const secondOldest = releases[1] ?? "";
    expect(selectReleasesToPrune(releases, oldest, 10)).toEqual([secondOldest]);

    const runtimeDir = makeTempDir("prune-staging-");
    for (const rel of releases) mkdirSync(path.join(runtimeDir, rel));
    const pruned = pruneStagingReleases(runtimeDir, oldest, 10);
    expect(pruned).toEqual([secondOldest]);
    expect(existsSync(path.join(runtimeDir, secondOldest))).toBe(false);
    expect(existsSync(path.join(runtimeDir, oldest))).toBe(true);
  });

  it("records the built .app fingerprint, rejects placeholders and missing records, and guards mismatches", () => {
    const root = makeTempDir("native-guard-");
    const installedDir = path.join(root, "installed");
    const bundleId = "com.example.secondfire.personal";

    // 1. Missing installed record must fail closed (staging directories never count as installed).
    expect(
      readInstalledRuntimeVersion({
        installedRuntimeDir: installedDir,
        platform: "ios",
        channel: "pilot",
        bundleId,
      }),
    ).toBeNull();
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "fp-computed",
        installedRuntimeVersion: null,
        platform: "ios",
        channel: "pilot",
        bundleId,
        installedRuntimeDir: installedDir,
      }),
    ).toThrow(/No installed ios fingerprint recorded.*--record-installed/i);

    // Explicit --allow-new-runtime-version or matching --expected-runtime-version allows proceeding.
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "fp-computed",
        installedRuntimeVersion: null,
        allowNewRuntimeVersion: true,
        platform: "ios",
        channel: "pilot",
        bundleId,
        installedRuntimeDir: installedDir,
      }),
    ).not.toThrow();
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "fp-computed",
        expectedRuntimeVersion: "fp-computed",
        installedRuntimeVersion: null,
      }),
    ).not.toThrow();

    // 2. Placeholder "file:fingerprint" is never accepted anywhere.
    const badApp = path.join(root, "Bad.app");
    mkdirSync(path.join(badApp, "EXUpdates.bundle"), { recursive: true });
    writeFileSync(path.join(badApp, "EXUpdates.bundle", "fingerprint"), "file:fingerprint\n");
    expect(() => readAppBundleFingerprint(badApp)).toThrow(/file:fingerprint/);
    expect(() => assertValidRuntimeFingerprint("file:fingerprint")).toThrow(/file:fingerprint/);
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "fp-computed",
        expectedRuntimeVersion: "file:fingerprint",
      }),
    ).toThrow(/file:fingerprint/);
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "fp-computed",
        installedRuntimeVersion: { runtimeVersion: "file:fingerprint", source: "bad.json" },
      }),
    ).toThrow(/file:fingerprint/);

    // 3. Record a real fingerprint from Secondfire.app/EXUpdates.bundle/fingerprint.
    const appPath = path.join(root, "Secondfire.app");
    mkdirSync(path.join(appPath, "EXUpdates.bundle"), { recursive: true });
    writeFileSync(
      path.join(appPath, "EXUpdates.bundle", "fingerprint"),
      "24a583295a72a72e6b9d3871c6bf05d15b691ecd\n",
    );
    const saved = recordInstalledRuntimeVersion({
      appPath,
      installedRuntimeDir: installedDir,
      platform: "ios",
      channel: "pilot",
      bundleId,
      personalTeam: true,
      now: new Date("2026-12-23T20:30:00.000Z"),
    });
    expect(saved.runtimeVersion).toBe("24a583295a72a72e6b9d3871c6bf05d15b691ecd");
    expect(saved.recordPath).toBe(path.join(installedDir, "ios", "pilot", `${bundleId}.json`));

    const loaded = readInstalledRuntimeVersion({
      installedRuntimeDir: installedDir,
      platform: "ios",
      channel: "pilot",
      bundleId,
    });
    expect(loaded).toEqual({
      runtimeVersion: "24a583295a72a72e6b9d3871c6bf05d15b691ecd",
      personalTeam: true,
      source: saved.recordPath,
    });

    // Different bundleId or channel stays isolated.
    expect(
      readInstalledRuntimeVersion({
        installedRuntimeDir: installedDir,
        platform: "ios",
        channel: "pilot",
        bundleId: "com.example.secondfire.other",
      }),
    ).toBeNull();

    // 4. Matching fingerprint passes; mismatched fingerprint fails clearly.
    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "24a583295a72a72e6b9d3871c6bf05d15b691ecd",
        installedRuntimeVersion: loaded,
      }),
    ).not.toThrow();

    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "ffffffffffffffffffffffffffffffffffffffff",
        installedRuntimeVersion: loaded,
      }),
    ).toThrow(/Native ios fingerprint changed.*--record-installed/i);

    expect(() =>
      assertMatchingRuntimeVersion({
        runtimeVersion: "ffffffffffffffffffffffffffffffffffffffff",
        expectedRuntimeVersion: "24a583295a72a72e6b9d3871c6bf05d15b691ecd",
        allowNewRuntimeVersion: true,
      }),
    ).toThrow(/expected 24a583295a72a72e6b9d3871c6bf05d15b691ecd/);

    const parsed = parseArgs([
      "--record-installed",
      appPath,
      "--installed-runtime-dir",
      installedDir,
      "--expected-runtime-version",
      "fp-abc",
      "--allow-new-runtime-version",
      "--personal-team",
    ]);
    expect(parsed.recordInstalled).toBe(appPath);
    expect(parsed.installedRuntimeDir).toBe(installedDir);
    expect(parsed.expectedRuntimeVersion).toBe("fp-abc");
    expect(parsed.allowNewRuntimeVersion).toBe(true);
    expect(parsed.personalTeam).toBe(true);
  });

  it("ignores comments and Android-only config in the iOS native fingerprint while keeping iOS native changes", () => {
    const swiftA = 'let url = "https://secondfire.app"\nfunc run() { return 1 }\n';
    const swiftWithComments =
      '// Android note: unrelated\nlet url = "https://secondfire.app" /* keep url */\n/* block\ncomment */\nfunc run() { return 1 }\n';
    const swiftChanged = 'let url = "https://secondfire.app"\nfunc run() { return 2 }\n';

    expect(fingerprintConfig.stripCodeComments(swiftWithComments)).toBe(
      fingerprintConfig.stripCodeComments(swiftA),
    );
    expect(fingerprintConfig.stripCodeComments(swiftChanged)).not.toBe(
      fingerprintConfig.stripCodeComments(swiftA),
    );

    const baseExpoConfig = {
      name: "Secondfire",
      ios: {
        bundleIdentifier: "com.example.secondfire.prova",
        infoPlist: { UIBackgroundModes: ["audio"] },
      },
      android: { package: "app.secondfire.mobile", blockedPermissions: ["A"] },
      web: { favicon: "a.png" },
      plugins: [
        "./plugins/with-android-no-gwp-asan",
        "./plugins/with-lan-cleartext",
        "./plugins/with-ios-text-cache",
        ["expo-sharing", { ios: { enabled: false }, android: { enabled: true } }],
      ],
    };
    const androidOnlyChange = {
      ...baseExpoConfig,
      android: { package: "app.secondfire.mobile", blockedPermissions: ["A", "B"] },
      web: { favicon: "b.png" },
      plugins: [
        "./plugins/with-android-gradle-perf",
        "./plugins/with-android-no-gwp-asan",
        "./plugins/with-lan-cleartext",
        "./plugins/with-ios-text-cache",
        ["expo-sharing", { ios: { enabled: false }, android: { enabled: false } }],
      ],
    };
    const iosNativeChange = {
      ...baseExpoConfig,
      ios: {
        ...baseExpoConfig.ios,
        infoPlist: { UIBackgroundModes: ["audio", "voip"] },
      },
    };

    expect(fingerprintConfig.normalizeExpoConfigForIos(JSON.stringify(androidOnlyChange))).toBe(
      fingerprintConfig.normalizeExpoConfigForIos(JSON.stringify(baseExpoConfig)),
    );
    expect(fingerprintConfig.normalizeExpoConfigForIos(JSON.stringify(iosNativeChange))).not.toBe(
      fingerprintConfig.normalizeExpoConfigForIos(JSON.stringify(baseExpoConfig)),
    );
  });

  it("keeps the iOS fingerprint when only the shown Secondfire version changes", () => {
    const fingerprint = (extra: Record<string, unknown>) =>
      fingerprintConfig.normalizeExpoConfigForIos(JSON.stringify({ name: "Secondfire", extra }));
    expect(fingerprint({ iosAppGroup: "group.example", secondfireVersion: "9.9.9" })).toBe(
      fingerprint({ iosAppGroup: "group.example" }),
    );
  });
});
