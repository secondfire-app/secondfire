import { createHash, timingSafeEqual, verify as verifyCrypto } from "node:crypto";
import { bundleFromJSON } from "@sigstore/bundle";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import tufSeeds from "@sigstore/tuf/seeds.json" with { type: "json" };
import type { TrustMaterial, VerificationPolicy, VerifierOptions } from "@sigstore/verify";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";

export const PI_AI_PACKAGE_NAME = "@earendil-works/pi-ai";
export const PI_AI_UNSCOPED_NAME = "pi-ai";
export const NPM_REGISTRY_ORIGIN = "https://registry.npmjs.org";
export const PI_AI_EXPECTED_REPOSITORY = "https://github.com/earendil-works/pi";
export const PI_AI_EXPECTED_OIDC_ISSUER = "https://token.actions.githubusercontent.com";
export const SLSA_PROVENANCE_PREDICATE_TYPE = "https://slsa.dev/provenance/v1";
export const MIN_RELEASE_AGE_MS = 24 * 60 * 60_000;

interface StableSemver {
  major: number;
  minor: number;
  patch: number;
}

export interface NpmRegistryKey {
  keyId: string;
  keyUsage: string;
  rawBytes: string;
  keyDetails?: string;
  validFor?: {
    start?: string;
    end?: string;
  };
}

export interface SigstoreTrustBundle {
  trustMaterial: TrustMaterial;
  npmKeys: readonly NpmRegistryKey[];
  verifierOptions?: VerifierOptions;
}

export interface NpmRegistrySignature {
  keyid: string;
  sig: string;
}

type VersionSelectionResult =
  | {
      status: "selected";
      version: string;
      integrity: string;
      signatures: readonly NpmRegistrySignature[];
      tarballUrl: string;
      attestationsUrl: string;
    }
  | { status: "up-to-date"; reason: string }
  | { status: "rejected"; reason: string };

const STABLE_SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SHA512_HEX_RE = /^[0-9a-f]{128}$/;

export function parseStableSemver(value: string): StableSemver | null {
  const match = STABLE_SEMVER_RE.exec(value);
  if (!match) return null;
  const major = Number.parseInt(match[1]!, 10);
  const minor = Number.parseInt(match[2]!, 10);
  const patch = Number.parseInt(match[3]!, 10);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return { major, minor, patch };
}

export function compareSemver(left: StableSemver, right: StableSemver): number {
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  return left.patch - right.patch;
}

export function expectedPackumentUrl(
  origin = NPM_REGISTRY_ORIGIN,
  packageName = PI_AI_PACKAGE_NAME,
): string {
  return `${origin}/${encodeNpmPackageForPath(packageName)}`;
}

export function expectedTarballUrl(
  version: string,
  origin = NPM_REGISTRY_ORIGIN,
  packageName = PI_AI_PACKAGE_NAME,
  unscopedName = PI_AI_UNSCOPED_NAME,
): string {
  return `${origin}/${packageName}/-/${unscopedName}-${version}.tgz`;
}

export function expectedAttestationsUrl(
  version: string,
  origin = NPM_REGISTRY_ORIGIN,
  packageName = PI_AI_PACKAGE_NAME,
): string {
  return `${origin}/-/npm/v1/attestations/${encodeNpmPackageForPath(packageName)}@${version}`;
}

export function expectedPackagePurl(version: string, packageName = PI_AI_PACKAGE_NAME): string {
  const slash = packageName.indexOf("/");
  if (packageName.startsWith("@") && slash > 1) {
    const scope = encodeURIComponent(packageName.slice(0, slash));
    const name = encodeURIComponent(packageName.slice(slash + 1));
    return `pkg:npm/${scope}/${name}@${version}`;
  }
  return `pkg:npm/${encodeURIComponent(packageName)}@${version}`;
}

function encodeNpmPackageForPath(packageName: string): string {
  return packageName.replace("/", "%2f");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Pick the highest compatible stable, non-deprecated version published at least 24h ago
 * according to `time[version]`, bounded by `dist-tags.latest` and never older than the
 * installed or currently applied version.
 */
export function selectEligibleVersion(
  packument: unknown,
  options: {
    installedVersion: string;
    activeVersion: string;
    nowMs: number;
    minAgeMs?: number;
    origin?: string;
    packageName?: string;
    unscopedName?: string;
  },
): VersionSelectionResult {
  const origin = options.origin ?? NPM_REGISTRY_ORIGIN;
  const packageName = options.packageName ?? PI_AI_PACKAGE_NAME;
  const unscopedName = options.unscopedName ?? PI_AI_UNSCOPED_NAME;
  const minAgeMs = options.minAgeMs ?? MIN_RELEASE_AGE_MS;

  const installed = parseStableSemver(options.installedVersion);
  const active = parseStableSemver(options.activeVersion);
  if (!installed || !active) {
    return { status: "rejected", reason: "Installed or active version is not valid stable semver" };
  }
  const floor = compareSemver(active, installed) >= 0 ? active : installed;

  if (!isPlainRecord(packument)) {
    return { status: "rejected", reason: "Packument is not a JSON object" };
  }
  if (packument.name !== packageName) {
    return { status: "rejected", reason: "Packument package name mismatch" };
  }
  const distTags = packument["dist-tags"];
  if (!isPlainRecord(distTags) || typeof distTags.latest !== "string") {
    return { status: "rejected", reason: "Packument is missing dist-tags.latest" };
  }
  const latest = parseStableSemver(distTags.latest);
  if (!latest) {
    return { status: "rejected", reason: "Packument dist-tags.latest is not a stable version" };
  }
  const versions = packument.versions;
  const times = packument.time;
  if (!isPlainRecord(versions) || !isPlainRecord(times)) {
    return { status: "rejected", reason: "Packument is missing versions or time metadata" };
  }

  let best:
    | {
        parsed: StableSemver;
        version: string;
        publishedAtMs: number;
        integrity: string;
        signatures: NpmRegistrySignature[];
        tarballUrl: string;
        attestationsUrl: string;
      }
    | undefined;
  let sawNewerButIneligible = false;
  let sawOlderOnly = true;

  for (const [versionKey, meta] of Object.entries(versions)) {
    const parsed = parseStableSemver(versionKey);
    if (!parsed) continue;
    if (parsed.major !== installed.major) continue;
    if (compareSemver(parsed, latest) > 0) continue;

    const cmpFloor = compareSemver(parsed, floor);
    if (cmpFloor < 0) continue;
    sawOlderOnly = false;
    if (cmpFloor === 0) continue;

    if (!isPlainRecord(meta) || meta.name !== packageName || meta.version !== versionKey) {
      sawNewerButIneligible = true;
      continue;
    }
    if (
      (typeof meta.deprecated === "string" && meta.deprecated.length > 0) ||
      (typeof meta.deprecated === "boolean" && meta.deprecated)
    ) {
      sawNewerButIneligible = true;
      continue;
    }

    const publishedRaw = times[versionKey];
    if (typeof publishedRaw !== "string") {
      sawNewerButIneligible = true;
      continue;
    }
    const publishedAtMs = Date.parse(publishedRaw);
    if (!Number.isFinite(publishedAtMs) || publishedAtMs > options.nowMs) {
      sawNewerButIneligible = true;
      continue;
    }
    if (options.nowMs - publishedAtMs < minAgeMs) {
      sawNewerButIneligible = true;
      continue;
    }

    const dist = meta.dist;
    if (!isPlainRecord(dist) || typeof dist.integrity !== "string") {
      sawNewerButIneligible = true;
      continue;
    }
    const tarballUrl = expectedTarballUrl(versionKey, origin, packageName, unscopedName);
    if (dist.tarball !== tarballUrl) {
      sawNewerButIneligible = true;
      continue;
    }
    const attestationsUrl = expectedAttestationsUrl(versionKey, origin, packageName);
    if (
      isPlainRecord(dist.attestations) &&
      typeof dist.attestations.url === "string" &&
      dist.attestations.url !== attestationsUrl
    ) {
      sawNewerButIneligible = true;
      continue;
    }
    if (!Array.isArray(dist.signatures) || dist.signatures.length === 0) {
      sawNewerButIneligible = true;
      continue;
    }
    const signatures: NpmRegistrySignature[] = [];
    for (const entry of dist.signatures) {
      if (
        isPlainRecord(entry) &&
        typeof entry.keyid === "string" &&
        entry.keyid.length > 0 &&
        typeof entry.sig === "string" &&
        entry.sig.length > 0
      ) {
        signatures.push({ keyid: entry.keyid, sig: entry.sig });
      }
    }
    if (signatures.length === 0) {
      sawNewerButIneligible = true;
      continue;
    }

    if (!best || compareSemver(parsed, best.parsed) > 0) {
      best = {
        parsed,
        version: versionKey,
        publishedAtMs,
        integrity: dist.integrity,
        signatures,
        tarballUrl,
        attestationsUrl,
      };
    }
  }

  if (!best) {
    if (sawOlderOnly) {
      return { status: "rejected", reason: "No version at or above active baseline" };
    }
    return {
      status: "up-to-date",
      reason: sawNewerButIneligible
        ? "Newer versions are not yet eligible (age, deprecation, or missing metadata)"
        : "Already on the latest eligible version",
    };
  }

  return {
    status: "selected",
    version: best.version,
    integrity: best.integrity,
    signatures: best.signatures,
    tarballUrl: best.tarballUrl,
    attestationsUrl: best.attestationsUrl,
  };
}

export function verifyTarballIntegrity(
  tarballBytes: Uint8Array,
  integrity: string,
): { ok: true; sha512Hex: string } | { ok: false; reason: string } {
  if (!integrity.startsWith("sha512-")) {
    return { ok: false, reason: "Integrity digest is not SHA-512" };
  }
  const encoded = integrity.slice("sha512-".length);
  if (!/^[A-Za-z0-9+/]+=*$/.test(encoded)) {
    return { ok: false, reason: "Integrity digest is not valid base64" };
  }
  const expected = Buffer.from(encoded, "base64");
  if (expected.byteLength !== 64 || expected.toString("base64") !== encoded) {
    return { ok: false, reason: "Integrity SHA-512 digest length mismatch" };
  }
  const actual = createHash("sha512").update(tarballBytes).digest();
  if (!timingSafeEqual(actual, expected)) {
    return { ok: false, reason: "Tarball SHA-512 integrity check failed" };
  }
  return { ok: true, sha512Hex: actual.toString("hex") };
}

export function verifyRegistrySignature(input: {
  packageName?: string;
  version: string;
  integrity: string;
  signatures: readonly NpmRegistrySignature[];
  keys: readonly NpmRegistryKey[];
  /** When the release was signed, from the verified transparency log, never npm's own date. */
  signedAtMs: number;
}): { ok: true; keyId: string } | { ok: false; reason: string } {
  const packageName = input.packageName ?? PI_AI_PACKAGE_NAME;
  const payload = Buffer.from(`${packageName}@${input.version}:${input.integrity}`, "utf8");
  const eligibleKeys = new Map<string, NpmRegistryKey>();
  for (const key of input.keys) {
    if (key.keyUsage !== "npm:signatures") continue;
    if (key.validFor?.start) {
      const startMs = Date.parse(key.validFor.start);
      if (!Number.isFinite(startMs) || input.signedAtMs < startMs) continue;
    }
    if (key.validFor?.end) {
      const endMs = Date.parse(key.validFor.end);
      if (!Number.isFinite(endMs) || input.signedAtMs > endMs) continue;
    }
    eligibleKeys.set(key.keyId, key);
  }
  if (eligibleKeys.size === 0) {
    return { ok: false, reason: "No valid pinned npm registry signing key for the signing time" };
  }

  for (const sig of input.signatures) {
    const key = eligibleKeys.get(sig.keyid);
    if (!key) continue;
    try {
      const spkiDer = Buffer.from(key.rawBytes, "base64");
      const signatureBytes = Buffer.from(sig.sig, "base64");
      const valid = verifyCrypto(
        "sha256",
        payload,
        { key: spkiDer, format: "der", type: "spki" },
        signatureBytes,
      );
      if (valid) return { ok: true, keyId: key.keyId };
    } catch {
      // Malformed signature or key; try remaining entries then fail closed.
    }
  }
  return { ok: false, reason: "npm registry signature verification failed" };
}

export function verifyProvenanceAttestation(input: {
  attestationsPayload: unknown;
  packageName?: string;
  version: string;
  expectedSha512Hex: string;
  nowMs: number;
  minAgeMs?: number;
  trustMaterial: TrustMaterial;
  verifierOptions?: VerifierOptions;
  expectedRepository?: string;
  expectedIssuer?: string;
}): { ok: true; signedAtMs: number } | { ok: false; reason: string } {
  const packageName = input.packageName ?? PI_AI_PACKAGE_NAME;
  const minAgeMs = input.minAgeMs ?? MIN_RELEASE_AGE_MS;
  const expectedRepository = input.expectedRepository ?? PI_AI_EXPECTED_REPOSITORY;
  const expectedIssuer = input.expectedIssuer ?? PI_AI_EXPECTED_OIDC_ISSUER;

  if (!SHA512_HEX_RE.test(input.expectedSha512Hex)) {
    return { ok: false, reason: "Expected SHA-512 hex digest is invalid" };
  }
  if (
    !isPlainRecord(input.attestationsPayload) ||
    !Array.isArray(input.attestationsPayload.attestations)
  ) {
    return { ok: false, reason: "Attestations payload is malformed" };
  }

  const provenanceEntry = input.attestationsPayload.attestations.find(
    (entry): entry is Record<string, unknown> =>
      isPlainRecord(entry) &&
      entry.predicateType === SLSA_PROVENANCE_PREDICATE_TYPE &&
      isPlainRecord(entry.bundle),
  );
  if (!provenanceEntry) {
    return { ok: false, reason: "Missing SLSA v1 provenance attestation" };
  }

  let bundle: ReturnType<typeof bundleFromJSON>;
  try {
    bundle = bundleFromJSON(provenanceEntry.bundle);
  } catch (error) {
    return {
      ok: false,
      reason: `Malformed Sigstore bundle: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (bundle.content.$case !== "dsseEnvelope") {
    return { ok: false, reason: "Provenance bundle does not contain a DSSE envelope" };
  }

  const verifierOptions: VerifierOptions = {
    tlogThreshold: 1,
    ctlogThreshold: 1,
    timestampThreshold: 1,
    ...input.verifierOptions,
  };
  const policy: VerificationPolicy = {
    extensions: { issuer: expectedIssuer },
    subjectAlternativeName: new RegExp(
      `^${escapeRegExp(expectedRepository)}/\\.github/workflows/[A-Za-z0-9._-]+\\.ya?ml@refs/tags/v${escapeRegExp(input.version)}$`,
    ),
  };

  try {
    const verifier = new Verifier(input.trustMaterial, verifierOptions);
    verifier.verify(toSignedEntity(bundle), policy);
  } catch (error) {
    return {
      ok: false,
      reason: `Sigstore provenance verification failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  // Enforce the 24h cooling-off window against the log's own time, which resists a backdated
  // npm time[version]. That time is signed only through the inclusion promise, so require one.
  const tlogEntries = bundle.verificationMaterial.tlogEntries;
  if (tlogEntries.length === 0) {
    return { ok: false, reason: "Provenance bundle has no transparency log entries" };
  }
  let signedAtMs = 0;
  for (const entry of tlogEntries) {
    if (!entry.inclusionPromise?.signedEntryTimestamp?.length) {
      return { ok: false, reason: "Provenance transparency log time is not signed" };
    }
    const integratedSec = Number(entry.integratedTime);
    if (!Number.isSafeInteger(integratedSec) || integratedSec <= 0) {
      return { ok: false, reason: "Provenance transparency log timestamp is invalid" };
    }
    const integratedMs = integratedSec * 1_000;
    if (integratedMs > input.nowMs || input.nowMs - integratedMs < minAgeMs) {
      return {
        ok: false,
        reason: "Provenance transparency log timestamp is newer than 24 hours",
      };
    }
    signedAtMs = Math.max(signedAtMs, integratedMs);
  }

  const envelope = bundle.content.dsseEnvelope;
  if (envelope.payloadType !== "application/vnd.in-toto+json") {
    return { ok: false, reason: "Provenance DSSE payload is not an in-toto statement" };
  }
  let statement: unknown;
  try {
    statement = JSON.parse(Buffer.from(envelope.payload).toString("utf8"));
  } catch {
    return { ok: false, reason: "Provenance in-toto payload is not valid JSON" };
  }

  if (
    !isPlainRecord(statement) ||
    statement._type !== "https://in-toto.io/Statement/v1" ||
    statement.predicateType !== SLSA_PROVENANCE_PREDICATE_TYPE ||
    !Array.isArray(statement.subject)
  ) {
    return { ok: false, reason: "Provenance in-toto statement header is invalid" };
  }

  const expectedPurl = expectedPackagePurl(input.version, packageName);
  const expectedDigestBytes = Buffer.from(input.expectedSha512Hex, "hex");
  const matchedSubject = statement.subject.some((subject) => {
    if (!isPlainRecord(subject) || subject.name !== expectedPurl) return false;
    if (!isPlainRecord(subject.digest) || typeof subject.digest.sha512 !== "string") return false;
    const rawHex = subject.digest.sha512.toLowerCase();
    if (!SHA512_HEX_RE.test(rawHex)) return false;
    return timingSafeEqual(Buffer.from(rawHex, "hex"), expectedDigestBytes);
  });
  if (!matchedSubject) {
    return { ok: false, reason: "Provenance subject PURL or SHA-512 digest mismatch" };
  }

  const predicate = statement.predicate;
  const buildDef = isPlainRecord(predicate) ? predicate.buildDefinition : undefined;
  const externalParams = isPlainRecord(buildDef) ? buildDef.externalParameters : undefined;
  const workflow = isPlainRecord(externalParams) ? externalParams.workflow : undefined;
  if (
    !isPlainRecord(workflow) ||
    workflow.repository !== expectedRepository ||
    workflow.ref !== `refs/tags/v${input.version}`
  ) {
    return { ok: false, reason: "Provenance workflow repository or tag mismatch" };
  }

  return { ok: true, signedAtMs };
}

let defaultTrustCache: SigstoreTrustBundle | undefined;

/**
 * Load Sigstore Public Good trusted root and pinned npm registry keys directly
 * from `@sigstore/tuf/seeds.json` in memory, without writing to disk or making
 * outbound TUF network requests.
 */
export function loadDefaultSigstoreTrust(): SigstoreTrustBundle {
  if (defaultTrustCache) return defaultTrustCache;
  // A static import: the server bundle rewrites it to a path that resolves from dist.
  const seeds = tufSeeds as Record<string, { targets?: Record<string, string> }>;
  const pub = seeds["https://tuf-repo-cdn.sigstore.dev"];
  const trustedRootB64 = pub?.targets?.["trusted_root.json"];
  const npmKeysB64 = pub?.targets?.["registry.npmjs.org%2Fkeys.json"];
  if (!trustedRootB64 || !npmKeysB64) {
    throw new Error("Pinned Sigstore TUF trust seeds are missing");
  }
  const trustedRootJson = JSON.parse(
    Buffer.from(trustedRootB64, "base64").toString("utf8"),
  ) as unknown;
  const trustMaterial = toTrustMaterial(TrustedRoot.fromJSON(trustedRootJson));
  const parsedNpmKeys = JSON.parse(Buffer.from(npmKeysB64, "base64").toString("utf8")) as {
    keys?: Array<{
      keyId?: string;
      keyUsage?: string;
      publicKey?: {
        rawBytes?: string;
        keyDetails?: string;
        validFor?: { start?: string; end?: string };
      };
    }>;
  };
  const npmKeys: NpmRegistryKey[] = (parsedNpmKeys.keys ?? [])
    .filter(
      (
        entry,
      ): entry is {
        keyId: string;
        keyUsage: string;
        publicKey: {
          rawBytes: string;
          keyDetails?: string;
          validFor?: { start?: string; end?: string };
        };
      } =>
        typeof entry.keyId === "string" &&
        typeof entry.keyUsage === "string" &&
        typeof entry.publicKey?.rawBytes === "string",
    )
    .map((entry) => ({
      keyId: entry.keyId,
      keyUsage: entry.keyUsage,
      rawBytes: entry.publicKey.rawBytes,
      keyDetails: entry.publicKey.keyDetails,
      validFor: entry.publicKey.validFor,
    }));
  if (npmKeys.length === 0) {
    throw new Error("Pinned npm registry signing keys are missing");
  }
  defaultTrustCache = { trustMaterial, npmKeys };
  return defaultTrustCache;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
