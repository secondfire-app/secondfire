import type { Api, Model } from "@earendil-works/pi-ai";
import type {
  DynamicCatalogProvider,
  InstalledProviderAnchor,
} from "./secondfire-dynamic-schema.js";
import {
  DYNAMIC_CATALOG_PROVIDERS,
  DYNAMIC_PROVIDER_TAR_PATHS,
  parseProviderModelCards,
} from "./secondfire-dynamic-schema.js";
import type { NpmRegistrySignature, SigstoreTrustBundle } from "./secondfire-npm-verify.js";
import {
  verifyProvenanceAttestation,
  verifyRegistrySignature,
  verifyTarballIntegrity,
} from "./secondfire-npm-verify.js";
import type { TarExtractLimits } from "./secondfire-tar.js";
import { extractTarGzFiles } from "./secondfire-tar.js";

/** A published release with everything needed to verify it again without the network. */
export interface CatalogPackage {
  version: string;
  integrity: string;
  signatures: readonly NpmRegistrySignature[];
  attestations: unknown;
  tarball: Buffer;
}

interface ProviderCard {
  provider: DynamicCatalogProvider;
  card: Model<Api>;
}

interface CatalogPackageChecks {
  packageName: string;
  expectedRepository: string;
  expectedIssuer: string;
  minAgeMs: number;
  nowMs: number;
  tarLimits: TarExtractLimits;
  trust: () => SigstoreTrustBundle;
  anchors: () => Record<DynamicCatalogProvider, InstalledProviderAnchor>;
}

/**
 * Verify a release and read its model cards, throwing on the first failed check. Releases from
 * npm and from disk take this same path, so neither source is trusted by itself.
 */
export async function readVerifiedCards(
  release: CatalogPackage,
  checks: CatalogPackageChecks,
): Promise<{ cards: ProviderCard[]; rejectedKeys: string[] }> {
  // Integrity, provenance and registry signature all come before the archive is read.
  const integrity = verifyTarballIntegrity(release.tarball, release.integrity);
  if (!integrity.ok) throw new Error(integrity.reason);
  const trust = checks.trust();
  const provenance = verifyProvenanceAttestation({
    attestationsPayload: release.attestations,
    packageName: checks.packageName,
    version: release.version,
    expectedSha512Hex: integrity.sha512Hex,
    nowMs: checks.nowMs,
    minAgeMs: checks.minAgeMs,
    trustMaterial: trust.trustMaterial,
    verifierOptions: trust.verifierOptions,
    expectedRepository: checks.expectedRepository,
    expectedIssuer: checks.expectedIssuer,
  });
  if (!provenance.ok) throw new Error(provenance.reason);
  const registry = verifyRegistrySignature({
    packageName: checks.packageName,
    version: release.version,
    integrity: release.integrity,
    signatures: release.signatures,
    keys: trust.npmKeys,
    signedAtMs: provenance.signedAtMs,
  });
  if (!registry.ok) throw new Error(registry.reason);

  const files = await extractTarGzFiles(
    release.tarball,
    DYNAMIC_CATALOG_PROVIDERS.map((provider) => DYNAMIC_PROVIDER_TAR_PATHS[provider]),
    checks.tarLimits,
  );
  const anchors = checks.anchors();
  const cards: ProviderCard[] = [];
  const rejectedKeys: string[] = [];
  for (const provider of DYNAMIC_CATALOG_PROVIDERS) {
    const bytes = files.get(DYNAMIC_PROVIDER_TAR_PATHS[provider]);
    if (!bytes) throw new Error(`Missing extracted data for ${provider}`);
    let json: unknown;
    try {
      json = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error(`Invalid JSON in ${provider} model catalog`);
    }
    const parsed = parseProviderModelCards(json, anchors[provider]);
    for (const card of parsed.models) cards.push({ provider, card });
    rejectedKeys.push(...parsed.rejected.map((entry) => `${provider}:${entry.key}`));
  }
  return { cards, rejectedKeys };
}
