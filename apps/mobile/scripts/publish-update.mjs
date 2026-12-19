#!/usr/bin/env node
/**
 * Build, verify, and sign an Expo Updates v1 release for Secondfire iOS builds.
 * Produces a self-contained staging directory ready to upload to /srv/mobile-updates/
 * on secondfire.app. Never prints private key material and never touches the server directly.
 */

import { execFileSync } from "node:child_process";
import { createHash, createSign, createVerify, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_BASE_URL = "https://secondfire.app";
const DEFAULT_CHANNEL = "pilot";
const DEFAULT_KEY_ID = "main";
const DEFAULT_PLATFORM = "ios";
const SUPPORTED_PLATFORMS = new Set(["ios"]);
const SAFE_CHANNEL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;
const DISALLOWED_HOSTS = new Set(["u.expo.dev", "rakazo.com"]);

const MIME_BY_EXT = {
  ".js": "application/javascript",
  ".hbc": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
};

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(mobileDir, "../..");

export function validateBaseUrl(rawUrl) {
  const trimmed = String(rawUrl ?? "")
    .trim()
    .replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid base URL: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !host || !/^https:\/\/[^/\\]/i.test(trimmed)) {
    throw new Error("Base URL must use https://.");
  }
  if (
    DISALLOWED_HOSTS.has(host) ||
    [...DISALLOWED_HOSTS].some((blocked) => host.endsWith(`.${blocked}`))
  ) {
    throw new Error(`Base URL must not target ${host}.`);
  }
  return trimmed;
}

function assertSafeSegment(value, label) {
  if (!value || value === "." || value === ".." || !SAFE_SEGMENT.test(value)) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
}

function sha256Base64Url(buffer) {
  return createHash("sha256").update(buffer).digest("base64url");
}

function md5Hex(buffer) {
  return createHash("md5").update(buffer).digest("hex");
}

function mimeForExtension(ext) {
  const normalized = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return MIME_BY_EXT[normalized] ?? "application/octet-stream";
}

function toPosixPath(relPath) {
  return relPath.split(path.sep).join("/");
}

export function formatReleaseId(now = new Date(), id = randomUUID()) {
  const stamp = now.toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z");
  const short = id.replace(/-/g, "").slice(0, 8);
  return `${stamp}-${short}`;
}

export function signManifest(manifestBytes, privateKeyPem, keyId = DEFAULT_KEY_ID) {
  const signature = createSign("RSA-SHA256").update(manifestBytes).sign(privateKeyPem, "base64");
  return `sig="${signature}", keyid="${keyId}", alg="rsa-v1_5-sha256"`;
}

export function verifyManifestSignature(
  manifestBytes,
  signatureHeader,
  certificatePem,
  expectedKeyId = DEFAULT_KEY_ID,
) {
  const sigMatch = signatureHeader.match(/sig="([^"]+)"/);
  const keyIdMatch = signatureHeader.match(/keyid="([^"]+)"/);
  const algMatch = signatureHeader.match(/alg="([^"]+)"/);
  if (!sigMatch?.[1] || keyIdMatch?.[1] !== expectedKeyId || algMatch?.[1] !== "rsa-v1_5-sha256") {
    return false;
  }
  return createVerify("RSA-SHA256")
    .update(manifestBytes)
    .verify(certificatePem, sigMatch[1], "base64");
}

export function selectReleasesToPrune(releaseNames, activeRelease, keep = 10) {
  const sorted = [...new Set(releaseNames)].sort().reverse();
  const retained = new Set(sorted.slice(0, Math.max(1, keep)));
  if (activeRelease) retained.add(activeRelease);
  return sorted.filter((name) => !retained.has(name));
}

function readPreviousRelease(pointerPath) {
  if (!existsSync(pointerPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(pointerPath, "utf8"));
    return typeof parsed.release === "string" && parsed.release.trim()
      ? parsed.release.trim()
      : null;
  } catch {
    return null;
  }
}

function assertPrivateKeySafe(privateKeyPath) {
  if (!existsSync(privateKeyPath)) {
    throw new Error(`Private signing key not found at ${privateKeyPath}.`);
  }
  const mode = statSync(privateKeyPath).mode & 0o077;
  if (mode !== 0) {
    throw new Error(
      `Private signing key ${privateKeyPath} has overly broad permissions; run chmod 600.`,
    );
  }
}

function writeSignedReleaseFiles({
  runtimeDir,
  releaseDir,
  releaseId,
  manifest,
  privateKeyPath,
  certificatePath,
  keyId,
}) {
  assertPrivateKeySafe(privateKeyPath);
  if (!existsSync(certificatePath)) {
    throw new Error(`Public certificate not found at ${certificatePath}.`);
  }

  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const privateKeyPem = readFileSync(privateKeyPath, "utf8");
  const certificatePem = readFileSync(certificatePath, "utf8");
  const signatureHeader = signManifest(manifestBytes, privateKeyPem, keyId);

  if (!verifyManifestSignature(manifestBytes, signatureHeader, certificatePem, keyId)) {
    throw new Error("Generated manifest signature failed verification against certificate.pem.");
  }

  writeFileSync(path.join(releaseDir, "manifest.json"), manifestBytes);
  writeFileSync(path.join(releaseDir, "manifest.sig"), `${signatureHeader}\n`, "utf8");

  const pointerPath = path.join(runtimeDir, "current.json");
  const previousRelease = readPreviousRelease(pointerPath);
  writeFileSync(
    pointerPath,
    `${JSON.stringify(
      {
        release: releaseId,
        id: manifest.id,
        createdAt: manifest.createdAt,
        ...(previousRelease ? { previousRelease } : {}),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  return { pointerPath, previousRelease };
}

export function buildSignedRelease({
  exportDir,
  outputDir,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  runtimeVersion,
  appVersion,
  baseUrl = DEFAULT_BASE_URL,
  privateKeyPath,
  certificatePath = path.join(mobileDir, "certs", "certificate.pem"),
  keyId = DEFAULT_KEY_ID,
  releaseId,
  now = new Date(),
}) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`Unsupported platform: ${platform}. Only ios is enabled.`);
  }
  if (!SAFE_CHANNEL.test(channel)) {
    throw new Error(`Invalid channel: ${channel}`);
  }
  assertSafeSegment(runtimeVersion, "runtimeVersion");
  const normalizedBaseUrl = validateBaseUrl(baseUrl);

  const metadataPath = path.join(exportDir, "metadata.json");
  if (!existsSync(metadataPath)) {
    throw new Error(`Missing Expo export metadata at ${metadataPath}.`);
  }
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8"));
  const platformMeta = metadata?.fileMetadata?.[platform];
  if (!platformMeta?.bundle) {
    throw new Error(`Expo export metadata has no ${platform} bundle entry.`);
  }

  const id = randomUUID();
  const createdAt = now.toISOString();
  const effectiveReleaseId = releaseId ?? formatReleaseId(now, id);
  assertSafeSegment(effectiveReleaseId, "releaseId");

  const runtimeDir = path.join(path.resolve(outputDir), channel, platform, runtimeVersion);
  const releaseDir = path.join(runtimeDir, effectiveReleaseId);
  mkdirSync(releaseDir, { recursive: true });

  const urlPrefix = `${normalizedBaseUrl}/downloads/mobile/${channel}/${platform}/${runtimeVersion}/${effectiveReleaseId}`;

  const bundleRel = toPosixPath(platformMeta.bundle);
  const bundleSrc = path.resolve(exportDir, platformMeta.bundle);
  const bundleDst = path.join(releaseDir, bundleRel);
  mkdirSync(path.dirname(bundleDst), { recursive: true });
  cpSync(bundleSrc, bundleDst);
  const bundleBytes = readFileSync(bundleDst);

  const launchAsset = {
    hash: sha256Base64Url(bundleBytes),
    key: md5Hex(bundleBytes),
    contentType: "application/javascript",
    url: `${urlPrefix}/${bundleRel}`,
  };

  const assets = [];
  for (const entry of platformMeta.assets ?? []) {
    const assetRel = toPosixPath(entry.path);
    const assetSrc = path.resolve(exportDir, entry.path);
    const assetDst = path.join(releaseDir, assetRel);
    mkdirSync(path.dirname(assetDst), { recursive: true });
    cpSync(assetSrc, assetDst);
    const assetBytes = readFileSync(assetDst);
    const ext = entry.ext ? (entry.ext.startsWith(".") ? entry.ext : `.${entry.ext}`) : "";
    assets.push({
      hash: sha256Base64Url(assetBytes),
      key: md5Hex(assetBytes),
      contentType: mimeForExtension(ext),
      ...(ext ? { fileExtension: ext } : {}),
      url: `${urlPrefix}/${assetRel}`,
    });
  }

  const manifest = {
    id,
    createdAt,
    runtimeVersion,
    launchAsset,
    assets,
    metadata: {},
    extra: {
      expoClient: {
        name: "Secondfire",
        slug: "rakazo",
        version: appVersion ?? runtimeVersion,
        runtimeVersion,
        platforms: [platform],
      },
    },
  };

  const { pointerPath, previousRelease } = writeSignedReleaseFiles({
    runtimeDir,
    releaseDir,
    releaseId: effectiveReleaseId,
    manifest,
    privateKeyPath,
    certificatePath,
    keyId,
  });

  return {
    release: effectiveReleaseId,
    id,
    createdAt,
    previousRelease,
    channel,
    platform,
    runtimeVersion,
    releaseDir,
    pointerPath,
    manifestUrl: `${normalizedBaseUrl}/api/mobile-updates/manifest`,
  };
}

export function buildRollbackRelease({
  sourceReleaseDir,
  outputDir,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  runtimeVersion,
  baseUrl = DEFAULT_BASE_URL,
  privateKeyPath,
  certificatePath = path.join(mobileDir, "certs", "certificate.pem"),
  keyId = DEFAULT_KEY_ID,
  releaseId,
  now = new Date(),
}) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`Unsupported platform: ${platform}. Only ios is enabled.`);
  }
  if (!SAFE_CHANNEL.test(channel)) {
    throw new Error(`Invalid channel: ${channel}`);
  }
  assertSafeSegment(runtimeVersion, "runtimeVersion");
  const normalizedBaseUrl = validateBaseUrl(baseUrl);

  const sourceManifestPath = path.join(sourceReleaseDir, "manifest.json");
  if (!existsSync(sourceManifestPath)) {
    throw new Error(`Source release manifest not found at ${sourceManifestPath}.`);
  }
  const sourceManifest = JSON.parse(readFileSync(sourceManifestPath, "utf8"));
  const sourceReleaseName = path.basename(path.resolve(sourceReleaseDir));

  const id = randomUUID();
  const createdAt = now.toISOString();
  const effectiveReleaseId = releaseId ?? formatReleaseId(now, id);
  assertSafeSegment(effectiveReleaseId, "releaseId");

  const runtimeDir = path.join(path.resolve(outputDir), channel, platform, runtimeVersion);
  const releaseDir = path.join(runtimeDir, effectiveReleaseId);
  mkdirSync(releaseDir, { recursive: true });

  for (const entry of readdirSync(sourceReleaseDir)) {
    if (entry === "manifest.json" || entry === "manifest.sig") continue;
    cpSync(path.join(sourceReleaseDir, entry), path.join(releaseDir, entry), { recursive: true });
  }

  const rewriteUrl = (rawUrl) => {
    const marker = `/downloads/mobile/${channel}/${platform}/${runtimeVersion}/${sourceReleaseName}/`;
    const idx = rawUrl.indexOf(marker);
    if (idx === -1) {
      throw new Error(`Cannot rewrite asset URL from source release: ${rawUrl}`);
    }
    const tail = rawUrl.slice(idx + marker.length);
    return `${normalizedBaseUrl}/downloads/mobile/${channel}/${platform}/${runtimeVersion}/${effectiveReleaseId}/${tail}`;
  };

  const manifest = {
    ...sourceManifest,
    id,
    createdAt,
    runtimeVersion,
    launchAsset: {
      ...sourceManifest.launchAsset,
      url: rewriteUrl(sourceManifest.launchAsset.url),
    },
    assets: (sourceManifest.assets ?? []).map((asset) => ({
      ...asset,
      url: rewriteUrl(asset.url),
    })),
  };

  const { pointerPath, previousRelease } = writeSignedReleaseFiles({
    runtimeDir,
    releaseDir,
    releaseId: effectiveReleaseId,
    manifest,
    privateKeyPath,
    certificatePath,
    keyId,
  });

  return {
    release: effectiveReleaseId,
    id,
    createdAt,
    previousRelease,
    rolledBackFrom: sourceReleaseName,
    channel,
    platform,
    runtimeVersion,
    releaseDir,
    pointerPath,
    manifestUrl: `${normalizedBaseUrl}/api/mobile-updates/manifest`,
  };
}

function readAppVersion() {
  const appJson = JSON.parse(readFileSync(path.join(mobileDir, "app.json"), "utf8"));
  const version = appJson?.expo?.version;
  if (typeof version !== "string" || !version.trim()) {
    throw new Error("Could not read expo.version from apps/mobile/app.json.");
  }
  return version.trim();
}

function parseArgs(argv) {
  const opts = {
    platform: DEFAULT_PLATFORM,
    channel: DEFAULT_CHANNEL,
    baseUrl: DEFAULT_BASE_URL,
    keyId: DEFAULT_KEY_ID,
    outputDir: path.join(mobileDir, ".ota-staging"),
    privateKeyPath:
      process.env.SECONDFIRE_MOBILE_UPDATE_KEY?.trim() ||
      path.join(homedir(), ".secondfire", "mobile-update-keys", "private-key.pem"),
    certificatePath: path.join(mobileDir, "certs", "certificate.pem"),
    runtimeVersion: undefined,
    skipExport: false,
    skipPackageCheck: false,
    exportDir: undefined,
    rollbackTo: undefined,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };
    if (arg === "--platform") opts.platform = next();
    else if (arg === "--channel") opts.channel = next();
    else if (arg === "--runtime-version") opts.runtimeVersion = next();
    else if (arg === "--base-url") opts.baseUrl = next();
    else if (arg === "--output-dir") opts.outputDir = next();
    else if (arg === "--private-key") opts.privateKeyPath = next();
    else if (arg === "--certificate") opts.certificatePath = next();
    else if (arg === "--key-id") opts.keyId = next();
    else if (arg === "--export-dir") opts.exportDir = next();
    else if (arg === "--rollback-to") opts.rollbackTo = next();
    else if (arg === "--skip-export") opts.skipExport = true;
    else if (arg === "--skip-package-check") opts.skipPackageCheck = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: node apps/mobile/scripts/publish-update.mjs [options]",
          "  --platform ios             Target platform (default: ios)",
          "  --channel <name>           Update channel (default: pilot)",
          "  --runtime-version <ver>    Runtime version (default: app.json expo.version)",
          "  --base-url <url>           Origin URL (default: https://secondfire.app)",
          "  --output-dir <dir>         Staging output directory (default: apps/mobile/.ota-staging)",
          "  --private-key <path>       RSA private key PEM (default: ~/.secondfire/mobile-update-keys/private-key.pem)",
          "  --certificate <path>       Public X.509 cert PEM (default: apps/mobile/certs/certificate.pem)",
          "  --skip-export              Reuse an existing Expo export directory",
          "  --export-dir <dir>         Path to existing Expo export directory",
          "  --rollback-to <dir>        Re-sign an existing release directory with a new update ID",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function runExpoExport(platform, channel, baseUrl, exportDir) {
  const env = {
    ...process.env,
    EXPO_PUBLIC_KOALA_PILOT: "1",
    EXPO_PUBLIC_API_URL: baseUrl,
    EXPO_NO_DOTENV: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_TELEMETRY: "1",
    RAKAZO_UPDATES_URL: `${baseUrl}/api/mobile-updates/manifest`,
    RAKAZO_UPDATES_CHANNEL: channel,
  };
  delete env.RAKAZO_EXPO_PROJECT_ID;
  delete env.RAKAZO_EXPO_OWNER;
  delete env.SENTRY_AUTH_TOKEN;
  delete env.EAS_BUILD_PROFILE;

  execFileSync(
    "pnpm",
    ["exec", "expo", "export", "--platform", platform, "--output-dir", exportDir],
    { cwd: mobileDir, env, stdio: "inherit" },
  );
}

function runPackageCheck(bundlePath) {
  const checker = path.join(repoRoot, "apps", "koala-pilot", "check-mobile-package.py");
  execFileSync("python3", [checker, bundlePath], { cwd: repoRoot, stdio: "inherit" });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const appVersion = readAppVersion();
  const runtimeVersion = opts.runtimeVersion ?? appVersion;
  const baseUrl = validateBaseUrl(opts.baseUrl);

  if (opts.rollbackTo) {
    const result = buildRollbackRelease({
      sourceReleaseDir: path.resolve(opts.rollbackTo),
      outputDir: opts.outputDir,
      platform: opts.platform,
      channel: opts.channel,
      runtimeVersion,
      baseUrl,
      privateKeyPath: opts.privateKeyPath,
      certificatePath: opts.certificatePath,
      keyId: opts.keyId,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  let tempExportDir = null;
  let exportDir;
  if (opts.skipExport) {
    exportDir = path.resolve(opts.exportDir ?? path.join(mobileDir, "dist"));
  } else {
    tempExportDir = mkdtempSync(path.join(tmpdir(), "secondfire-mobile-export-"));
    exportDir = tempExportDir;
  }

  try {
    if (!opts.skipExport) {
      runExpoExport(opts.platform, opts.channel, baseUrl, exportDir);
    }

    if (!opts.skipPackageCheck) {
      const metadata = JSON.parse(readFileSync(path.join(exportDir, "metadata.json"), "utf8"));
      const bundleRel = metadata?.fileMetadata?.[opts.platform]?.bundle;
      if (!bundleRel) throw new Error(`Missing ${opts.platform} bundle in metadata.json.`);
      runPackageCheck(path.resolve(exportDir, bundleRel));
    }

    const result = buildSignedRelease({
      exportDir,
      outputDir: opts.outputDir,
      platform: opts.platform,
      channel: opts.channel,
      runtimeVersion,
      appVersion,
      baseUrl,
      privateKeyPath: opts.privateKeyPath,
      certificatePath: opts.certificatePath,
      keyId: opts.keyId,
    });

    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (tempExportDir) {
      rmSync(tempExportDir, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
