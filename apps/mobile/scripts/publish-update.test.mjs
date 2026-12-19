import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  buildRollbackRelease,
  buildSignedRelease,
  selectReleasesToPrune,
  validateBaseUrl,
  verifyManifestSignature,
} from "./publish-update.mjs";

const tempDirs = [];

function makeTempDir(prefix = "publish-update-test-") {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function generateTestCert(dir) {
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

function makeFakeExport(dir) {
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

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("publish-update script", () => {
  it("builds a signed Expo Updates v1 release targeting secondfire.app and verifies its signature", () => {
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
      runtimeVersion: "1.0.32",
      appVersion: "1.0.32",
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

    assert.equal(verifyManifestSignature(manifestBytes, signatureHeader, certPem, "main"), true);

    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    assert.equal(manifest.runtimeVersion, "1.0.32");
    assert.equal(manifest.launchAsset.fileExtension, undefined);
    assert.match(
      manifest.launchAsset.url,
      /^https:\/\/secondfire\.app\/downloads\/mobile\/pilot\/ios\/1\.0\.32\/2026-12-20T10-15-00-000Z-[a-f0-9]{8}\/_expo\/static\/js\/ios\/entry-abc\.hbc$/,
    );
    assert.equal(manifest.assets.length, 1);
    assert.equal(manifest.assets[0].fileExtension, ".png");
    assert.equal(manifest.assets[0].contentType, "image/png");

    const pointer = JSON.parse(readFileSync(release.pointerPath, "utf8"));
    assert.equal(pointer.release, release.release);
    assert.equal(pointer.id, release.id);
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
      runtimeVersion: "1.0.32",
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
      runtimeVersion: "1.0.32",
      baseUrl: "https://secondfire.app",
      privateKeyPath: keyPath,
      certificatePath: certPath,
      now: new Date("2026-12-20T11:00:00.000Z"),
    });

    assert.notEqual(rolledBack.id, first.id);
    assert.notEqual(rolledBack.release, first.release);
    assert.equal(rolledBack.previousRelease, first.release);

    const manifestBytes = readFileSync(path.join(rolledBack.releaseDir, "manifest.json"));
    const signatureHeader = readFileSync(
      path.join(rolledBack.releaseDir, "manifest.sig"),
      "utf8",
    ).trim();
    assert.equal(
      verifyManifestSignature(
        manifestBytes,
        signatureHeader,
        readFileSync(certPath, "utf8"),
        "main",
      ),
      true,
    );
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    assert.ok(manifest.launchAsset.url.includes(rolledBack.release));
  });

  it("rejects upstream and non-HTTPS domains and prunes releases beyond the newest 10", () => {
    assert.throws(() => validateBaseUrl("https://rakazo.com"));
    assert.throws(() => validateBaseUrl("https://u.expo.dev"));
    assert.throws(() => validateBaseUrl("http://secondfire.app"));
    assert.equal(validateBaseUrl("https://secondfire.app/"), "https://secondfire.app");

    const releases = Array.from(
      { length: 12 },
      (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}T00-00-00Z`,
    );
    const pruned = selectReleasesToPrune(releases, releases[0], 10);
    assert.equal(pruned.length, 1);
    assert.deepEqual(pruned, [releases[1]]);
  });
});
