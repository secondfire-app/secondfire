#!/usr/bin/env node
/**
 * Build, verify, and sign an Expo Updates v1 release or rollback directive for Secondfire iOS
 * builds. Produces a self-contained staging directory ready to upload to /srv/mobile-updates/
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
const DEFAULT_KEEP_RELEASES = 10;
const SUPPORTED_PLATFORMS = new Set(["ios"]);
const SAFE_CHANNEL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;
const DISALLOWED_HOSTS = new Set(["u.expo.dev", "rakazo.com"]);
const ALLOWED_XCODE_ENV_KEYS = new Set([
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_KOALA_PILOT",
  "EXPO_PUBLIC_SECONDFIRE_PILOT",
  "EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES",
  "RAKAZO_IOS_BUNDLE_ID",
  "RAKAZO_UPDATES_URL",
  "RAKAZO_UPDATES_CHANNEL",
  "RAKAZO_APPLE_TEAM_ID",
  "RAKAZO_PASSKEY_DEVELOPER_MODE",
  "SECONDFIRE_IOS_PERSONAL_TEAM",
]);
const DEFAULT_INSTALLED_RUNTIME_DIR = path.join(
  homedir(),
  ".secondfire",
  "mobile-installed-runtime",
);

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
// The same preset the web build and the phone build instructions load.
const presetPath = path.join(repoRoot, "apps", "secondfire", "deployment.sh");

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
  const stamp = now.toISOString().replace(/[:.]/g, "-");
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

export function parseKeepCount(raw) {
  const text = String(raw ?? "").trim();
  if (!/^[1-9]\d*$/.test(text)) {
    throw new Error(`Invalid --keep value "${raw}": must be a positive integer.`);
  }
  const value = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid --keep value "${raw}": must be a positive integer.`);
  }
  return value;
}

function releaseSortKey(name) {
  return name.replace(/^rollback-/, "");
}

export function selectReleasesToPrune(releaseNames, activeRelease, keep = DEFAULT_KEEP_RELEASES) {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error(`Invalid keep count "${keep}": must be a positive integer.`);
  }
  const sorted = [...new Set(releaseNames)].sort((a, b) => {
    const keyDiff = releaseSortKey(b).localeCompare(releaseSortKey(a));
    return keyDiff !== 0 ? keyDiff : b.localeCompare(a);
  });
  const retained = new Set(sorted.slice(0, keep));
  if (activeRelease) retained.add(activeRelease);
  return sorted.filter((name) => !retained.has(name));
}

export function pruneStagingReleases(runtimeDir, activeRelease, keep = DEFAULT_KEEP_RELEASES) {
  if (!existsSync(runtimeDir)) return [];
  const entries = readdirSync(runtimeDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const toPrune = selectReleasesToPrune(entries, activeRelease, keep);
  for (const name of toPrune) {
    rmSync(path.join(runtimeDir, name), { recursive: true, force: true });
  }
  return toPrune;
}

export function parseXcodeEnvLocal(filePath) {
  if (!existsSync(filePath)) return {};
  const parsed = {};
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    if (!ALLOWED_XCODE_ENV_KEYS.has(key)) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) parsed[key] = value;
  }
  return parsed;
}

export function buildPilotExportEnv({
  baseUrl,
  channel,
  bundleId,
  xcodeEnvPath = path.join(mobileDir, "ios", ".xcode.env.local"),
  baseEnv = process.env,
}) {
  const fromXcode = parseXcodeEnvLocal(xcodeEnvPath);
  const preset = Object.fromEntries(
    Object.entries(parseXcodeEnvLocal(presetPath)).filter(([key]) =>
      key.startsWith("EXPO_PUBLIC_"),
    ),
  );
  const resolvedBundleId =
    bundleId?.trim() ||
    baseEnv.RAKAZO_IOS_BUNDLE_ID?.trim() ||
    fromXcode.RAKAZO_IOS_BUNDLE_ID?.trim();
  if (!resolvedBundleId) {
    throw new Error(
      "Missing RAKAZO_IOS_BUNDLE_ID. Pass --bundle-id, set RAKAZO_IOS_BUNDLE_ID, or ensure apps/mobile/ios/.xcode.env.local exists.",
    );
  }

  const normalizedBaseUrl = validateBaseUrl(baseUrl);
  const env = {
    ...baseEnv,
    ...fromXcode,
    ...preset,
    EXPO_PUBLIC_API_URL: normalizedBaseUrl,
    RAKAZO_IOS_BUNDLE_ID: resolvedBundleId,
    RAKAZO_UPDATES_URL: `${normalizedBaseUrl}/api/mobile-updates/manifest`,
    RAKAZO_UPDATES_CHANNEL: channel,
    EXPO_NO_DOTENV: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_TELEMETRY: "1",
  };
  delete env.RAKAZO_EXPO_PROJECT_ID;
  delete env.RAKAZO_EXPO_OWNER;
  delete env.SENTRY_AUTH_TOKEN;
  delete env.EAS_BUILD_PROFILE;
  return env;
}

export function loadPublicExpoClient({ env, runtimeVersion, platform = DEFAULT_PLATFORM }) {
  const stdout = execFileSync("pnpm", ["exec", "expo", "config", "--type", "public", "--json"], {
    cwd: mobileDir,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const config = JSON.parse(stdout);
  return {
    ...config,
    runtimeVersion,
    platforms: [platform],
  };
}

export function assertValidRuntimeFingerprint(value, label = "runtimeVersion") {
  const trimmed = String(value ?? "").trim();
  if (!trimmed || trimmed === "file:fingerprint" || trimmed.startsWith("file:")) {
    throw new Error(
      `Invalid ${label} "${trimmed}": placeholder "file:fingerprint" is not an installed runtime fingerprint.`,
    );
  }
  assertSafeSegment(trimmed, label);
  return trimmed;
}

export function installedRuntimePath({
  installedRuntimeDir = DEFAULT_INSTALLED_RUNTIME_DIR,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  bundleId,
}) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`Unsupported platform: ${platform}. Only ios is enabled.`);
  }
  if (!SAFE_CHANNEL.test(channel)) {
    throw new Error(`Invalid channel: ${channel}`);
  }
  assertSafeSegment(bundleId, "bundleId");
  return path.join(path.resolve(installedRuntimeDir), platform, channel, `${bundleId}.json`);
}

export function readAppBundleFingerprint(appPath) {
  const resolved = path.resolve(appPath);
  const candidates = [
    path.join(resolved, "EXUpdates.bundle", "fingerprint"),
    path.join(resolved, "EXUpdates.bundle", "Contents", "Resources", "fingerprint"),
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const raw = readFileSync(candidate, "utf8").trim();
    const runtimeVersion = assertValidRuntimeFingerprint(raw, candidate);
    return { runtimeVersion, fingerprintPath: candidate };
  }
  throw new Error(
    `Missing EXUpdates.bundle/fingerprint inside ${resolved}. Build the Release .app with Xcode and RAKAZO_UPDATES_URL enabled first.`,
  );
}

export function recordInstalledRuntimeVersion({
  appPath,
  installedRuntimeDir = DEFAULT_INSTALLED_RUNTIME_DIR,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  bundleId,
  personalTeam = false,
  now = new Date(),
}) {
  const { runtimeVersion, fingerprintPath } = readAppBundleFingerprint(appPath);
  const recordPath = installedRuntimePath({ installedRuntimeDir, platform, channel, bundleId });
  mkdirSync(path.dirname(recordPath), { recursive: true });
  const record = {
    platform,
    channel,
    bundleId,
    runtimeVersion,
    ...(personalTeam ? { personalTeam: true } : {}),
    recordedAt: now.toISOString(),
  };
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return { runtimeVersion, personalTeam: Boolean(personalTeam), recordPath, fingerprintPath };
}

export function readInstalledRuntimeVersion({
  installedRuntimeDir = DEFAULT_INSTALLED_RUNTIME_DIR,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  bundleId,
}) {
  const recordPath = installedRuntimePath({ installedRuntimeDir, platform, channel, bundleId });
  if (!existsSync(recordPath)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(recordPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Invalid installed runtime record at ${recordPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const runtimeVersion = assertValidRuntimeFingerprint(parsed?.runtimeVersion, recordPath);
  return {
    runtimeVersion,
    personalTeam: Boolean(parsed?.personalTeam),
    source: recordPath,
  };
}

export function assertMatchingRuntimeVersion({
  runtimeVersion,
  expectedRuntimeVersion,
  installedRuntimeVersion,
  allowNewRuntimeVersion = false,
  platform = DEFAULT_PLATFORM,
  channel = DEFAULT_CHANNEL,
  bundleId = "",
  installedRuntimeDir = DEFAULT_INSTALLED_RUNTIME_DIR,
}) {
  const computed = assertValidRuntimeFingerprint(runtimeVersion, "computed runtimeVersion");
  if (expectedRuntimeVersion !== undefined) {
    const expected = assertValidRuntimeFingerprint(
      expectedRuntimeVersion,
      "--expected-runtime-version",
    );
    if (computed !== expected) {
      throw new Error(
        `Native ${platform} fingerprint changed (expected ${expected}, computed ${computed}). Installed phones will not receive this over-the-air update; reinstall with Xcode over USB first.`,
      );
    }
    return;
  }
  if (installedRuntimeVersion) {
    const installed = assertValidRuntimeFingerprint(
      installedRuntimeVersion.runtimeVersion,
      installedRuntimeVersion.source ?? "installed runtimeVersion",
    );
    if (computed !== installed && !allowNewRuntimeVersion) {
      throw new Error(
        `Native ${platform} fingerprint changed (${installed} -> ${computed}, recorded in ${installedRuntimeVersion.source}). Installed phones will not receive this over-the-air update; reinstall with Xcode over USB and re-run --record-installed, or pass --allow-new-runtime-version.`,
      );
    }
    return;
  }
  if (!allowNewRuntimeVersion) {
    const expectedFile = bundleId
      ? installedRuntimePath({ installedRuntimeDir, platform, channel, bundleId })
      : path.join(path.resolve(installedRuntimeDir), platform, channel, "<bundle-id>.json");
    throw new Error(
      `No installed ${platform} fingerprint recorded at ${expectedFile}. After installing with Xcode over USB, run: node apps/mobile/scripts/publish-update.mjs --record-installed <path-to-Secondfire.app> --channel ${channel} --bundle-id <bundle-id> (or pass --expected-runtime-version <hash> or --allow-new-runtime-version).`,
    );
  }
}

export function computeRuntimeFingerprint(platform, env) {
  const stdout = execFileSync(
    "pnpm",
    ["exec", "expo-updates", "fingerprint:generate", "--platform", platform],
    {
      cwd: mobileDir,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const parsed = JSON.parse(stdout);
  const hash = typeof parsed?.hash === "string" ? parsed.hash.trim() : "";
  if (!hash) {
    throw new Error("Could not compute runtime fingerprint via expo-updates fingerprint:generate.");
  }
  return hash;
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

function signAndVerifyPayload({ payloadBytes, privateKeyPath, certificatePath, keyId, label }) {
  assertPrivateKeySafe(privateKeyPath);
  if (!existsSync(certificatePath)) {
    throw new Error(`Public certificate not found at ${certificatePath}.`);
  }
  const privateKeyPem = readFileSync(privateKeyPath, "utf8");
  const certificatePem = readFileSync(certificatePath, "utf8");
  const signatureHeader = signManifest(payloadBytes, privateKeyPem, keyId);
  if (!verifyManifestSignature(payloadBytes, signatureHeader, certificatePem, keyId)) {
    throw new Error(`Generated ${label} signature failed verification against certificate.pem.`);
  }
  return signatureHeader;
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
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const signatureHeader = signAndVerifyPayload({
    payloadBytes: manifestBytes,
    privateKeyPath,
    certificatePath,
    keyId,
    label: "manifest",
  });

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
  expoClient,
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
  if (!expoClient || typeof expoClient !== "object") {
    throw new Error(
      "Missing public expoClient config; generate it from the installed build configuration.",
    );
  }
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
        ...expoClient,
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
    runtimeDir,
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
    runtimeDir,
    releaseDir,
    pointerPath,
    manifestUrl: `${normalizedBaseUrl}/api/mobile-updates/manifest`,
  };
}

export function buildRollbackToEmbeddedDirective({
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

  const commitTime = now.toISOString();
  const effectiveReleaseId = releaseId ?? `${formatReleaseId(now)}-rollback`;
  assertSafeSegment(effectiveReleaseId, "releaseId");

  const runtimeDir = path.join(path.resolve(outputDir), channel, platform, runtimeVersion);
  const releaseDir = path.join(runtimeDir, effectiveReleaseId);
  mkdirSync(releaseDir, { recursive: true });

  const directive = {
    type: "rollBackToEmbedded",
    parameters: { commitTime },
  };
  const directiveBytes = Buffer.from(`${JSON.stringify(directive, null, 2)}\n`, "utf8");
  const signatureHeader = signAndVerifyPayload({
    payloadBytes: directiveBytes,
    privateKeyPath,
    certificatePath,
    keyId,
    label: "directive",
  });

  writeFileSync(path.join(releaseDir, "directive.json"), directiveBytes);
  writeFileSync(path.join(releaseDir, "directive.sig"), `${signatureHeader}\n`, "utf8");

  const pointerPath = path.join(runtimeDir, "current.json");
  const previousRelease = readPreviousRelease(pointerPath);
  writeFileSync(
    pointerPath,
    `${JSON.stringify(
      {
        kind: "directive",
        directive: "rollBackToEmbedded",
        release: effectiveReleaseId,
        commitTime,
        ...(previousRelease ? { previousRelease } : {}),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  return {
    kind: "directive",
    directive: "rollBackToEmbedded",
    release: effectiveReleaseId,
    commitTime,
    previousRelease,
    channel,
    platform,
    runtimeVersion,
    runtimeDir,
    releaseDir,
    pointerPath,
    manifestUrl: `${normalizedBaseUrl}/api/mobile-updates/manifest`,
  };
}

export function parseArgs(argv) {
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
    bundleId: undefined,
    runtimeVersion: undefined,
    expectedRuntimeVersion: process.env.SECONDFIRE_EXPECTED_RUNTIME_VERSION?.trim() || undefined,
    allowNewRuntimeVersion: false,
    installedRuntimeDir:
      process.env.SECONDFIRE_INSTALLED_RUNTIME_DIR?.trim() || DEFAULT_INSTALLED_RUNTIME_DIR,
    recordInstalled: undefined,
    personalTeam: process.env.SECONDFIRE_IOS_PERSONAL_TEAM === "1",
    keepReleases: DEFAULT_KEEP_RELEASES,
    skipExport: false,
    skipPackageCheck: false,
    exportDir: undefined,
    rollbackTo: undefined,
    rollbackToEmbedded: false,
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
    else if (arg === "--bundle-id") opts.bundleId = next();
    else if (arg === "--runtime-version") opts.runtimeVersion = next();
    else if (arg === "--expected-runtime-version") opts.expectedRuntimeVersion = next();
    else if (arg === "--allow-new-runtime-version") opts.allowNewRuntimeVersion = true;
    else if (arg === "--installed-runtime-dir") opts.installedRuntimeDir = next();
    else if (arg === "--record-installed") opts.recordInstalled = next();
    else if (arg === "--personal-team") opts.personalTeam = true;
    else if (arg === "--base-url") opts.baseUrl = next();
    else if (arg === "--output-dir") opts.outputDir = next();
    else if (arg === "--private-key") opts.privateKeyPath = next();
    else if (arg === "--certificate") opts.certificatePath = next();
    else if (arg === "--key-id") opts.keyId = next();
    else if (arg === "--keep") opts.keepReleases = parseKeepCount(next());
    else if (arg === "--export-dir") opts.exportDir = next();
    else if (arg === "--rollback-to") opts.rollbackTo = next();
    else if (arg === "--rollback-to-embedded") opts.rollbackToEmbedded = true;
    else if (arg === "--skip-export") opts.skipExport = true;
    else if (arg === "--skip-package-check") opts.skipPackageCheck = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: node apps/mobile/scripts/publish-update.mjs [options]",
          "  --platform ios             Target platform (default: ios)",
          "  --channel <name>           Update channel (default: pilot)",
          "  --bundle-id <id>           Installed iOS bundle ID (or RAKAZO_IOS_BUNDLE_ID / ios/.xcode.env.local)",
          "  --runtime-version <hash>          Runtime version override (default: expo-updates fingerprint)",
          "  --expected-runtime-version <hash> Fail before export if the native fingerprint differs",
          "  --allow-new-runtime-version       Allow publishing without a matching recorded installed fingerprint",
          "  --record-installed <app-path>     Read EXUpdates.bundle/fingerprint from a built .app and save it under ~/.secondfire/",
          "  --installed-runtime-dir <dir>     Directory for recorded installed fingerprints (default: ~/.secondfire/mobile-installed-runtime)",
          "  --personal-team                   Use Personal Team iOS config (also set automatically from recorded builds or SECONDFIRE_IOS_PERSONAL_TEAM=1)",
          "  --base-url <url>           Origin URL (default: https://secondfire.app)",
          "  --output-dir <dir>         Staging output directory (default: apps/mobile/.ota-staging)",
          "  --private-key <path>       RSA private key PEM (default: ~/.secondfire/mobile-update-keys/private-key.pem)",
          "  --certificate <path>       Public X.509 cert PEM (default: apps/mobile/certs/certificate.pem)",
          "  --keep <n>                 Number of recent releases to retain in staging (default: 10)",
          "  --skip-export              Reuse an existing Expo export directory",
          "  --export-dir <dir>         Path to existing Expo export directory",
          "  --rollback-to <dir>        Re-sign an existing release directory with a new update ID",
          "  --rollback-to-embedded     Sign a rollBackToEmbedded directive to revert to the Xcode build",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function runExpoExport(platform, exportEnv, exportDir) {
  execFileSync(
    "pnpm",
    ["exec", "expo", "export", "--platform", platform, "--output-dir", exportDir],
    { cwd: mobileDir, env: exportEnv, stdio: "inherit" },
  );
}

function runPackageCheck(bundlePath) {
  const checker = path.join(repoRoot, "apps", "secondfire", "check-mobile-package.py");
  execFileSync("python3", [checker, bundlePath], { cwd: repoRoot, stdio: "inherit" });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const baseUrl = validateBaseUrl(opts.baseUrl);
  const exportEnv = buildPilotExportEnv({
    baseUrl,
    channel: opts.channel,
    bundleId: opts.bundleId,
  });
  const bundleId = exportEnv.RAKAZO_IOS_BUNDLE_ID;

  if (opts.recordInstalled) {
    const personalTeam = opts.personalTeam || exportEnv.SECONDFIRE_IOS_PERSONAL_TEAM === "1";
    const recorded = recordInstalledRuntimeVersion({
      appPath: opts.recordInstalled,
      installedRuntimeDir: opts.installedRuntimeDir,
      platform: opts.platform,
      channel: opts.channel,
      bundleId,
      personalTeam,
    });
    console.log(JSON.stringify(recorded, null, 2));
    return;
  }

  const installedRuntimeVersion =
    !opts.rollbackToEmbedded && !opts.rollbackTo && !opts.runtimeVersion
      ? readInstalledRuntimeVersion({
          installedRuntimeDir: opts.installedRuntimeDir,
          platform: opts.platform,
          channel: opts.channel,
          bundleId,
        })
      : null;

  if (
    (opts.personalTeam || installedRuntimeVersion?.personalTeam) &&
    !exportEnv.SECONDFIRE_IOS_PERSONAL_TEAM
  ) {
    exportEnv.SECONDFIRE_IOS_PERSONAL_TEAM = "1";
  }

  const runtimeVersion = opts.runtimeVersion ?? computeRuntimeFingerprint(opts.platform, exportEnv);

  if (!opts.rollbackToEmbedded && !opts.rollbackTo && !opts.runtimeVersion) {
    assertMatchingRuntimeVersion({
      runtimeVersion,
      expectedRuntimeVersion: opts.expectedRuntimeVersion,
      installedRuntimeVersion,
      allowNewRuntimeVersion: opts.allowNewRuntimeVersion,
      platform: opts.platform,
      channel: opts.channel,
      bundleId,
      installedRuntimeDir: opts.installedRuntimeDir,
    });
  } else if (opts.expectedRuntimeVersion !== undefined) {
    assertMatchingRuntimeVersion({
      runtimeVersion,
      expectedRuntimeVersion: opts.expectedRuntimeVersion,
      installedRuntimeVersion: null,
      allowNewRuntimeVersion: false,
      platform: opts.platform,
      channel: opts.channel,
      bundleId,
      installedRuntimeDir: opts.installedRuntimeDir,
    });
  }

  if (opts.rollbackToEmbedded) {
    const result = buildRollbackToEmbeddedDirective({
      outputDir: opts.outputDir,
      platform: opts.platform,
      channel: opts.channel,
      runtimeVersion,
      baseUrl,
      privateKeyPath: opts.privateKeyPath,
      certificatePath: opts.certificatePath,
      keyId: opts.keyId,
    });
    const prunedReleases = pruneStagingReleases(
      result.runtimeDir,
      result.release,
      opts.keepReleases,
    );
    console.log(JSON.stringify({ ...result, prunedReleases }, null, 2));
    return;
  }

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
    const prunedReleases = pruneStagingReleases(
      result.runtimeDir,
      result.release,
      opts.keepReleases,
    );
    console.log(JSON.stringify({ ...result, prunedReleases }, null, 2));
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
      runExpoExport(opts.platform, exportEnv, exportDir);
    }

    if (!opts.skipPackageCheck) {
      const metadata = JSON.parse(readFileSync(path.join(exportDir, "metadata.json"), "utf8"));
      const bundleRel = metadata?.fileMetadata?.[opts.platform]?.bundle;
      if (!bundleRel) throw new Error(`Missing ${opts.platform} bundle in metadata.json.`);
      runPackageCheck(path.resolve(exportDir, bundleRel));
    }

    const expoClient = loadPublicExpoClient({
      env: exportEnv,
      runtimeVersion,
      platform: opts.platform,
    });

    const result = buildSignedRelease({
      exportDir,
      outputDir: opts.outputDir,
      platform: opts.platform,
      channel: opts.channel,
      runtimeVersion,
      expoClient,
      baseUrl,
      privateKeyPath: opts.privateKeyPath,
      certificatePath: opts.certificatePath,
      keyId: opts.keyId,
    });

    const prunedReleases = pruneStagingReleases(
      result.runtimeDir,
      result.release,
      opts.keepReleases,
    );
    console.log(JSON.stringify({ ...result, prunedReleases }, null, 2));
  } finally {
    if (tempExportDir) {
      rmSync(tempExportDir, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
