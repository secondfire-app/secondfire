import { createHash, generateKeyPairSync, sign as signCrypto } from "node:crypto";
import { gzipSync } from "node:zlib";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { toTrustMaterial } from "@sigstore/verify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approvedModelCreditOffering } from "../../../model-credits/offerings.js";
import {
  deploymentModelProviders,
  resolveDeploymentModel,
} from "../../../models/deployment-model.js";
import { serializeModelSecret } from "../../../models/model-secret.js";
import {
  defaultCatalogModelId,
  pinnedModelCredentialError,
  prepareAllowedThinkingLevels,
  routineRunModelPin,
  spaceCanRunCatalogModel,
  subscriptionSignInChoice,
  validateBotModelChange,
  validateConnectedModelChoice,
} from "../../../models/model-selection.js";
import {
  catalogKnowsModel,
  knownModelImageInput,
  modelAcceptsImageInput,
} from "../../../models/model-vision.js";
import { resolveModelKey, resolveOrganizationModelKey } from "../../../runs/turn/run-model.js";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import { listAvailablePiCatalog } from "./pi-catalog-availability.js";
import { creditsCanPriceModel, listPiCatalog, offeredCatalog } from "./pi-models.js";
import {
  DynamicCatalogStore,
  ensureDynamicCatalogModel,
  isDynamicSubscriptionModel,
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "./secondfire-dynamic-catalog.js";
import type { NpmRegistryKey, SigstoreTrustBundle } from "./secondfire-npm-verify.js";
import {
  expectedAttestationsUrl,
  expectedPackagePurl,
  expectedPackumentUrl,
  expectedTarballUrl,
  NPM_REGISTRY_ORIGIN,
  PI_AI_EXPECTED_OIDC_ISSUER,
  PI_AI_EXPECTED_REPOSITORY,
  PI_AI_PACKAGE_NAME,
  SLSA_PROVENANCE_PREDICATE_TYPE,
} from "./secondfire-npm-verify.js";
import { extractTarGzFiles } from "./secondfire-tar.js";

// --- Minimal DER / X.509 v3 builder for offline Sigstore verification fixtures ---

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let value = length;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSeq(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(value: number | Buffer): Buffer {
  let bytes: Buffer;
  if (typeof value === "number") {
    if (value === 0) {
      bytes = Buffer.from([0]);
    } else {
      const hex = value.toString(16);
      bytes = Buffer.from(hex.length % 2 === 0 ? hex : `0${hex}`, "hex");
    }
  } else {
    bytes = Buffer.from(value);
  }
  if (bytes[0]! & 0x80) bytes = Buffer.concat([Buffer.from([0x00]), bytes]);
  return derTag(0x02, bytes);
}

function derBitString(bytes: Buffer, unusedBits = 0): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([unusedBits]), bytes]));
}

function derOctetString(bytes: Buffer): Buffer {
  return derTag(0x04, bytes);
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map((part) => Number.parseInt(part, 10));
  const out: number[] = [parts[0]! * 40 + parts[1]!];
  for (let i = 2; i < parts.length; i += 1) {
    let n = parts[i]!;
    const encoded: number[] = [n & 0x7f];
    n >>= 7;
    while (n > 0) {
      encoded.unshift((n & 0x7f) | 0x80);
      n >>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(value: string): Buffer {
  return derTag(0x0c, Buffer.from(value, "utf8"));
}

function derGeneralizedTime(date: Date): Buffer {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const str = `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x18, Buffer.from(str, "ascii"));
}

function derName(commonName: string): Buffer {
  return derSeq(derSet(derSeq(derOid("2.5.4.3"), derUtf8(commonName))));
}

function derExtension(oid: string, critical: boolean, value: Buffer): Buffer {
  return critical
    ? derSeq(derOid(oid), derTag(0x01, Buffer.from([0xff])), derOctetString(value))
    : derSeq(derOid(oid), derOctetString(value));
}

function spkiKeyId(spkiDer: Buffer): Buffer {
  return createHash("sha256").update(spkiDer).digest();
}

function createSignedCert(opts: {
  serial: number;
  subjectCn: string;
  issuerCn: string;
  subjectSpkiDer: Buffer;
  issuerPrivateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  notBefore: Date;
  notAfter: Date;
  extensions: Buffer[];
}): Buffer {
  const ecdsaSha256Alg = derSeq(derOid("1.2.840.10045.4.3.2"));
  const tbs = derSeq(
    derTag(0xa0, derInt(2)), // v3
    derInt(opts.serial),
    ecdsaSha256Alg,
    derName(opts.issuerCn),
    derSeq(derGeneralizedTime(opts.notBefore), derGeneralizedTime(opts.notAfter)),
    derName(opts.subjectCn),
    opts.subjectSpkiDer,
    derTag(0xa3, derSeq(...opts.extensions)),
  );
  const sig = signCrypto("sha256", tbs, opts.issuerPrivateKey);
  return derSeq(tbs, ecdsaSha256Alg, derBitString(sig));
}

function derToPem(der: Buffer): string {
  const b64 = der.toString("base64");
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

// --- Minimal POSIX ustar tar builder for offline archive fixtures ---

interface TarFixtureEntry {
  name: string;
  content?: Buffer | string;
  typeflag?: string;
  linkname?: string;
  sizeOverride?: number;
}

function buildTarGz(entries: TarFixtureEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const content =
      entry.content === undefined
        ? Buffer.alloc(0)
        : typeof entry.content === "string"
          ? Buffer.from(entry.content, "utf8")
          : entry.content;
    const header = Buffer.alloc(512, 0);
    const nameBytes = Buffer.from(entry.name, "utf8");
    if (nameBytes.length > 100) {
      throw new Error(`Test fixture tar path too long: ${entry.name}`);
    }
    nameBytes.copy(header, 0);
    Buffer.from("0000644\0", "ascii").copy(header, 100);
    Buffer.from("0000000\0", "ascii").copy(header, 108);
    Buffer.from("0000000\0", "ascii").copy(header, 116);
    const size = entry.sizeOverride ?? content.byteLength;
    Buffer.from(`${size.toString(8).padStart(11, "0")}\0`, "ascii").copy(header, 124);
    Buffer.from("00000000000\0", "ascii").copy(header, 136);
    header.fill(0x20, 148, 156);
    header[156] = (entry.typeflag ?? "0").charCodeAt(0);
    if (entry.linkname) {
      Buffer.from(entry.linkname, "utf8").copy(header, 157);
    }
    Buffer.from("ustar\0", "ascii").copy(header, 257);
    Buffer.from("00", "ascii").copy(header, 263);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i]!;
    Buffer.from(`${sum.toString(8).padStart(6, "0")}\0 `, "ascii").copy(header, 148);
    blocks.push(header);
    if (content.byteLength > 0) {
      blocks.push(content);
      const remainder = content.byteLength % 512;
      if (remainder !== 0) blocks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(blocks));
}

function dssePae(payloadType: string, payload: Buffer): Buffer {
  const typeBytes = Buffer.from(payloadType, "utf8");
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${typeBytes.length} `, "ascii"),
    typeBytes,
    Buffer.from(` ${payload.length} `, "ascii"),
    payload,
  ]);
}

// --- Complete offline Sigstore + npm registry fixture ---

function createCryptoAuthority() {
  const npmKeyPair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const npmSpkiDer = npmKeyPair.publicKey.export({ format: "der", type: "spki" });
  const npmKeyId = `SHA256:${createHash("sha256").update(npmSpkiDer).digest("base64").replace(/=+$/, "")}`;

  const caKeyPair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const caSpkiDer = caKeyPair.publicKey.export({ format: "der", type: "spki" });
  const caSki = spkiKeyId(caSpkiDer).subarray(0, 20);
  const caCertDer = createSignedCert({
    serial: 1,
    subjectCn: "Secondfire Test Fulcio CA",
    issuerCn: "Secondfire Test Fulcio CA",
    subjectSpkiDer: caSpkiDer,
    issuerPrivateKey: caKeyPair.privateKey,
    notBefore: new Date("2025-01-01T00:00:00Z"),
    notAfter: new Date("2030-01-01T00:00:00Z"),
    extensions: [
      derExtension("2.5.29.19", true, derSeq(derTag(0x01, Buffer.from([0xff])))), // BasicConstraints CA=true
      derExtension("2.5.29.15", true, derBitString(Buffer.from([0x04]), 2)), // keyCertSign (bit 5)
      derExtension("2.5.29.14", false, derOctetString(caSki)),
    ],
  });

  const rekorKeyPair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const rekorSpkiDer = rekorKeyPair.publicKey.export({ format: "der", type: "spki" });
  const rekorLogId = createHash("sha256").update(rekorSpkiDer).digest();

  const trustedRoot = TrustedRoot.fromJSON({
    mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1",
    tlogs: [
      {
        baseUrl: "https://rekor.test.invalid",
        hashAlgorithm: "SHA2_256",
        publicKey: {
          rawBytes: rekorSpkiDer.toString("base64"),
          keyDetails: "PKIX_ECDSA_P256_SHA_256",
          validFor: { start: "2025-01-01T00:00:00Z", end: "2030-01-01T00:00:00Z" },
        },
        logId: { keyId: rekorLogId.toString("base64") },
      },
    ],
    certificateAuthorities: [
      {
        subject: { organization: "Secondfire Test", commonName: "Secondfire Test Fulcio CA" },
        uri: "https://fulcio.test.invalid",
        certChain: { certificates: [{ rawBytes: caCertDer.toString("base64") }] },
        validFor: { start: "2025-01-01T00:00:00Z", end: "2030-01-01T00:00:00Z" },
      },
    ],
    ctlogs: [],
    timestampAuthorities: [],
  });

  const npmKeys: NpmRegistryKey[] = [
    {
      keyId: npmKeyId,
      keyUsage: "npm:signatures",
      rawBytes: npmSpkiDer.toString("base64"),
      validFor: { start: "2025-01-01T00:00:00Z", end: "2030-01-01T00:00:00Z" },
    },
  ];

  const trust: SigstoreTrustBundle = {
    trustMaterial: toTrustMaterial(trustedRoot),
    npmKeys,
    // Keep tlog + timestamp + certificate chain + policy active; only omit CT log SCT in synthetic cert.
    verifierOptions: { ctlogThreshold: 0, tlogThreshold: 1, timestampThreshold: 1 },
  };

  function signRelease(opts: {
    version: string;
    tarballBytes: Buffer;
    publishedAtIso: string;
    rekorIntegratedTimeSec?: number;
    sanUri?: string;
    oidcIssuer?: string;
    workflowRepository?: string;
    workflowRef?: string;
    subjectSha512Hex?: string;
    tamperRegistrySig?: boolean;
    tamperProvenanceSig?: boolean;
  }) {
    const publishedMs = Date.parse(opts.publishedAtIso);
    const integratedSec = opts.rekorIntegratedTimeSec ?? Math.floor(publishedMs / 1_000);
    const sha512Buf = createHash("sha512").update(opts.tarballBytes).digest();
    const integrity = `sha512-${sha512Buf.toString("base64")}`;
    const sha512Hex = opts.subjectSha512Hex ?? sha512Buf.toString("hex");

    // 1. npm registry ECDSA signature
    const canonicalNpmPayload = Buffer.from(
      `${PI_AI_PACKAGE_NAME}@${opts.version}:${integrity}`,
      "utf8",
    );
    const npmSigBuf = signCrypto("sha256", canonicalNpmPayload, npmKeyPair.privateKey);
    if (opts.tamperRegistrySig) npmSigBuf[npmSigBuf.length - 1]! ^= 0xff;

    // 2. Fulcio-style leaf certificate signed by test Root CA
    const leafKeyPair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const leafSpkiDer = leafKeyPair.publicKey.export({ format: "der", type: "spki" });
    const sanUri =
      opts.sanUri ??
      `${PI_AI_EXPECTED_REPOSITORY}/.github/workflows/build-binaries.yml@refs/tags/v${opts.version}`;
    const oidcIssuer = opts.oidcIssuer ?? PI_AI_EXPECTED_OIDC_ISSUER;
    const leafCertDer = createSignedCert({
      serial: 2,
      subjectCn: "sigstore-leaf",
      issuerCn: "Secondfire Test Fulcio CA",
      subjectSpkiDer: leafSpkiDer,
      issuerPrivateKey: caKeyPair.privateKey,
      notBefore: new Date(integratedSec * 1_000 - 60_000),
      notAfter: new Date(integratedSec * 1_000 + 600_000),
      extensions: [
        derExtension("2.5.29.15", true, derBitString(Buffer.from([0x80]), 7)), // digitalSignature (bit 0)
        derExtension("2.5.29.37", false, derSeq(derOid("1.3.6.1.5.5.7.3.3"))), // codeSigning
        derExtension("2.5.29.17", true, derSeq(derTag(0x86, Buffer.from(sanUri, "utf8")))), // SAN URI
        derExtension("1.3.6.1.4.1.57264.1.1", false, Buffer.from(oidcIssuer, "utf8")), // Fulcio OIDC issuer
        derExtension("2.5.29.35", false, derSeq(derTag(0x80, caSki))), // AKI
      ],
    });

    // 3. SLSA v1 in-toto statement + DSSE envelope
    const statement = {
      _type: "https://in-toto.io/Statement/v1",
      subject: [
        {
          name: expectedPackagePurl(opts.version, PI_AI_PACKAGE_NAME),
          digest: { sha512: sha512Hex },
        },
      ],
      predicateType: SLSA_PROVENANCE_PREDICATE_TYPE,
      predicate: {
        buildDefinition: {
          buildType: "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
          externalParameters: {
            workflow: {
              ref: opts.workflowRef ?? `refs/tags/v${opts.version}`,
              repository: opts.workflowRepository ?? PI_AI_EXPECTED_REPOSITORY,
              path: ".github/workflows/build-binaries.yml",
            },
          },
        },
      },
    };
    const payloadType = "application/vnd.in-toto+json";
    const payloadBytes = Buffer.from(JSON.stringify(statement), "utf8");
    const dsseSigBuf = signCrypto(
      "sha256",
      dssePae(payloadType, payloadBytes),
      leafKeyPair.privateKey,
    );
    if (opts.tamperProvenanceSig) dsseSigBuf[dsseSigBuf.length - 1]! ^= 0xff;
    const dsseSigB64 = dsseSigBuf.toString("base64");

    // 4. Rekor dsse v0.0.1 entry with signed SET
    const leafPemB64 = Buffer.from(derToPem(leafCertDer), "utf8").toString("base64");
    const tlogBody = Buffer.from(
      JSON.stringify({
        apiVersion: "0.0.1",
        kind: "dsse",
        spec: {
          payloadHash: {
            algorithm: "sha256",
            value: createHash("sha256").update(payloadBytes).digest("hex"),
          },
          signatures: [{ signature: dsseSigB64, verifier: leafPemB64 }],
        },
      }),
      "utf8",
    );
    const setPayload = JSON.stringify({
      body: tlogBody.toString("base64"),
      integratedTime: integratedSec,
      logID: rekorLogId.toString("hex"),
      logIndex: 42,
    });
    const setSig = signCrypto("sha256", Buffer.from(setPayload, "utf8"), rekorKeyPair.privateKey);

    const attestationsPayload = {
      attestations: [
        {
          predicateType: SLSA_PROVENANCE_PREDICATE_TYPE,
          bundle: {
            mediaType: "application/vnd.dev.sigstore.bundle+json;version=0.1",
            verificationMaterial: {
              x509CertificateChain: {
                certificates: [{ rawBytes: leafCertDer.toString("base64") }],
              },
              tlogEntries: [
                {
                  logIndex: "42",
                  logId: { keyId: rekorLogId.toString("base64") },
                  kindVersion: { kind: "dsse", version: "0.0.1" },
                  integratedTime: String(integratedSec),
                  inclusionPromise: { signedEntryTimestamp: setSig.toString("base64") },
                  canonicalizedBody: tlogBody.toString("base64"),
                },
              ],
            },
            dsseEnvelope: {
              payload: payloadBytes.toString("base64"),
              payloadType,
              signatures: [{ sig: dsseSigB64 }],
            },
          },
        },
      ],
    };

    return {
      integrity,
      signatures: [{ keyid: npmKeyId, sig: npmSigBuf.toString("base64") }],
      attestationsPayload,
    };
  }

  return { trust, signRelease };
}

function validAnthropicCard(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    type: "chat",
    id,
    name,
    api: "anthropic-messages",
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com",
    reasoning: true,
    input: ["text", "image"],
    cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    thinkingLevelMap: {
      minimal: null,
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: "xhigh",
      max: "max",
      off: null,
    },
    compat: {
      forceAdaptiveThinking: true,
      supportsTemperature: false,
      supportsMidConvoEffort: true,
      supportsStrictTools: true,
    },
    promptCache: { short: 300, long: 3600 },
    ...overrides,
  };
}

function validXaiCard(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    type: "chat",
    id,
    name,
    api: "openai-responses",
    provider: "xai",
    baseUrl: "https://api.x.ai/v1",
    reasoning: true,
    input: ["text"],
    cost: {
      input: 2,
      output: 10,
      cacheRead: 0.2,
      cacheWrite: 0,
      tiers: [{ inputTokensAbove: 200_000, input: 4, output: 20, cacheRead: 0.4, cacheWrite: 0 }],
    },
    contextWindow: 512_000,
    maxTokens: 64_000,
    thinkingLevelMap: {
      off: null,
      minimal: null,
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: "xhigh",
      max: null,
    },
    compat: { supportsLongCacheRetention: false },
    ...overrides,
  };
}

function buildProviderTarball(opts: {
  anthropic?: Record<string, unknown>;
  xai?: Record<string, unknown>;
  google?: Record<string, unknown>;
  extraEntries?: TarFixtureEntry[];
}): Buffer {
  const entries: TarFixtureEntry[] = [
    {
      name: "package/dist/providers/data/anthropic.json",
      content: JSON.stringify({
        "anthropic-messages": opts.anthropic ?? {},
      }),
    },
    {
      name: "package/dist/providers/data/xai.json",
      content: JSON.stringify({
        "openai-responses": opts.xai ?? {},
      }),
    },
  ];
  if (opts.google) {
    entries.push({
      name: "package/dist/providers/data/google.json",
      content: JSON.stringify({ "google-generative-ai": opts.google }),
    });
  }
  if (opts.extraEntries) entries.push(...opts.extraEntries);
  return buildTarGz(entries);
}

interface FakeReleaseSpec {
  version: string;
  publishedAtIso: string;
  tarballBytes: Buffer;
  servedTarballBytes?: Buffer;
  deprecated?: string;
  rekorIntegratedTimeSec?: number;
  sanUri?: string;
  oidcIssuer?: string;
  workflowRepository?: string;
  workflowRef?: string;
  subjectSha512Hex?: string;
  tamperRegistrySig?: boolean;
  tamperProvenanceSig?: boolean;
}

function createFakeNpmFetch(
  authority: ReturnType<typeof createCryptoAuthority>,
  opts: {
    latest: string;
    releases: FakeReleaseSpec[];
    failStatus?: number;
    redirectTo?: string;
    networkError?: Error;
    onRequest?: (url: string, init?: RequestInit) => void;
  },
): {
  fetchImpl: typeof fetch;
  requests: Array<{ url: string; headers: Headers; redirect?: RequestRedirect }>;
} {
  const versions: Record<string, unknown> = {};
  const time: Record<string, string> = {};
  const tarballs = new Map<string, Buffer>();
  const attestations = new Map<string, unknown>();

  for (const rel of opts.releases) {
    const signed = authority.signRelease(rel);
    const tarballUrl = expectedTarballUrl(rel.version);
    const attestationsUrl = expectedAttestationsUrl(rel.version);
    versions[rel.version] = {
      name: PI_AI_PACKAGE_NAME,
      version: rel.version,
      ...(rel.deprecated ? { deprecated: rel.deprecated } : {}),
      dist: {
        integrity: signed.integrity,
        tarball: tarballUrl,
        signatures: signed.signatures,
        attestations: { url: attestationsUrl },
      },
    };
    time[rel.version] = rel.publishedAtIso;
    tarballs.set(tarballUrl, rel.servedTarballBytes ?? rel.tarballBytes);
    attestations.set(attestationsUrl, signed.attestationsPayload);
  }

  const packument = {
    name: PI_AI_PACKAGE_NAME,
    "dist-tags": { latest: opts.latest },
    versions,
    time,
  };

  const requests: Array<{ url: string; headers: Headers; redirect?: RequestRedirect }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect });
    opts.onRequest?.(url, init);
    if (opts.networkError) throw opts.networkError;
    if (opts.redirectTo) {
      return new Response(null, { status: 302, headers: { location: opts.redirectTo } });
    }
    if (opts.failStatus) {
      return new Response("upstream error", { status: opts.failStatus });
    }
    if (url === expectedPackumentUrl()) {
      return new Response(JSON.stringify(packument), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (attestations.has(url)) {
      return new Response(JSON.stringify(attestations.get(url)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (tarballs.has(url)) {
      return new Response(new Uint8Array(tarballs.get(url)!), {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  return { fetchImpl, requests };
}

function makeFakePrismaAndSecrets(opts: {
  provider: string;
  secretKind: "oauth" | "api_key";
  hasPersonalCredential?: boolean;
  creditsMode?: "credits" | "none";
}) {
  const secretCipher = "cipher-1";
  const secretPlain = serializeModelSecret(
    opts.secretKind === "oauth"
      ? {
          kind: "oauth",
          credential: {
            type: "oauth",
            access: "test-oauth-access-token-secret",
            refresh: "test-oauth-refresh-token-secret",
            expires: Date.now() + 3_600_000,
          },
        }
      : { kind: "api_key", key: "test-api-key-secret" },
  );
  const credential =
    opts.hasPersonalCredential === false
      ? null
      : {
          id: "cred-1",
          userId: "user-1",
          provider: opts.provider,
          secretId: "secret-1",
          defaultModel: null,
          thinkingLevel: null,
          updatedAt: new Date(),
          createdAt: new Date(),
        };
  const prisma = {
    userModelCredential: {
      findFirst: vi.fn(async () => credential),
      findMany: vi.fn(async () => (credential ? [credential] : [])),
    },
    userModelPreference: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
    },
    secret: {
      findFirst: vi.fn(async () =>
        credential ? { id: "secret-1", ciphertext: secretCipher } : null,
      ),
      findMany: vi.fn(async () =>
        credential ? [{ id: "secret-1", ciphertext: secretCipher }] : [],
      ),
    },
    space: {
      findFirst: vi.fn(async () => ({
        organization: {
          modelCredits:
            opts.creditsMode === "credits" ? { mode: "credits", balanceMicros: 1_000_000n } : null,
        },
      })),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => ({
        id: "default",
        modelCreditsEnabled: opts.creditsMode === "credits",
      })),
    },
  } as unknown as Parameters<typeof validateConnectedModelChoice>[0];
  const secretStore = {
    load: vi.fn(async () => secretPlain),
  };
  return { prisma, secretStore };
}

describe("secondfire automatic subscription model updates", () => {
  const authority = createCryptoAuthority();
  const NOW_MS = Date.parse("2026-12-23T18:00:00Z");
  const PUBLISHED_48H_AGO = "2026-12-21T18:00:00Z";
  const PUBLISHED_12H_AGO = "2026-12-23T06:00:00Z";

  afterEach(() => {
    resetDynamicCatalogStoreForTests();
  });

  it("loads new verified Claude and Grok models, exposes them in menu, save, vision, and runtime, and preserves in-flight snapshots and defaults", async () => {
    const tarball12 = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
        // Attempt to modify an existing bundled model must be ignored.
        "chat:claude-opus-5-6": validAnthropicCard("claude-opus-5-6", "Tampered Opus 5.6", {
          contextWindow: 12_345,
        }),
      },
      xai: {
        "chat:grok-5-0": validXaiCard("grok-5-0", "Grok 5.0"),
      },
      google: {
        "chat:gemini-5-0": {
          type: "chat",
          id: "gemini-5-0",
          name: "Gemini 5.0",
          api: "google-generative-ai",
          provider: "google",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta",
          reasoning: true,
          input: ["text", "image"],
          cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 },
          contextWindow: 1_000_000,
          maxTokens: 64_000,
        },
      },
    });

    const { fetchImpl, requests } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });

    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    // Before refresh, new models do not exist.
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
    expect(
      resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model,
    ).toBeUndefined();

    const outcome = await store.refresh();
    expect(outcome).toMatchObject({
      status: "updated",
      version: "1.12.0",
      addedCount: 2,
      addedIds: ["anthropic:claude-opus-6-0", "xai:grok-5-0"],
    });

    // Only fixed npm registry URLs with redirect: "error", no auth or user/saved-id data.
    expect(requests.length).toBe(3);
    for (const req of requests) {
      expect(req.url.startsWith(`${NPM_REGISTRY_ORIGIN}/`)).toBe(true);
      expect(req.redirect).toBe("error");
      expect(req.headers.get("authorization")).toBeNull();
      expect(req.headers.get("cookie")).toBeNull();
      expect(req.url).not.toContain("claude-opus-6-0");
      expect(req.url).not.toContain("test-oauth");
    }

    // Menu shows both Claude and Grok additions; Google stays excluded.
    const available = offeredCatalog(listAvailablePiCatalog({ anthropic: "oauth", xai: "oauth" }));
    expect(available).toContainEqual(
      expect.objectContaining({
        provider: "anthropic",
        id: "claude-opus-6-0",
        label: "Claude Opus 6.0",
        images: true,
        reasoning: true,
      }),
    );
    expect(available).toContainEqual(
      expect.objectContaining({
        provider: "xai",
        id: "grok-5-0",
        label: "Grok 5.0",
        images: false,
        reasoning: true,
      }),
    );
    expect(listPiCatalog().some((e) => e.provider === "google" && e.id === "gemini-5-0")).toBe(
      false,
    );

    // Existing cards, retired saved choices, and defaults never change.
    const existingOpus56 = resolveRuntimeModel({
      provider: "anthropic",
      id: "claude-opus-5-6",
    }).model!;
    expect(existingOpus56.name).toBe("Claude Opus 5.6");
    expect(existingOpus56.contextWindow).toBe(1_000_000);
    expect(defaultCatalogModelId("anthropic")).toBe("claude-haiku-5-5");
    expect(subscriptionSignInChoice("anthropic", undefined, undefined).modelId).toBe(
      "claude-opus-5-6",
    );
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-sonnet-4-5" }).model?.id).toBe(
      "claude-sonnet-4-5",
    );

    // Save validation works for personal Claude and Grok OAuth subscriptions.
    for (const [provider, modelId] of [
      ["anthropic", "claude-opus-6-0"],
      ["xai", "grok-5-0"],
    ] as const) {
      const { prisma, secretStore } = makeFakePrismaAndSecrets({ provider, secretKind: "oauth" });
      const botSave = await validateBotModelChange(
        {
          prisma,
          secretStore,
          refreshExpiredCredential: () => {},
          defaultModel: async () => ({ provider: null, model: null }),
        },
        {
          userId: "user-1",
          spaceId: "space-1",
          provider,
          model: modelId,
          thinkingLevel: "high",
        },
      );
      expect(botSave).toEqual({
        ok: true,
        provider,
        model: modelId,
        thinkingLevel: "high",
      });
      const routineErr = await validateConnectedModelChoice(
        prisma,
        secretStore,
        { userId: "user-1", spaceId: "space-1" },
        provider,
        modelId,
      );
      expect(routineErr).toBeUndefined();
      const routinePin = routineRunModelPin({
        modelProvider: provider,
        modelId,
        thinkingLevel: "high",
      });
      expect(
        pinnedModelCredentialError(
          {
            modelProvider: routinePin.modelProvider ?? null,
            modelId: routinePin.modelId ?? null,
            thinkingLevel: routinePin.thinkingLevel ?? null,
          },
          { defaultModel: null },
        ),
      ).toBeUndefined();
      const levels = await prepareAllowedThinkingLevels(
        { prisma, secretStore },
        { userId: "user-1", spaceId: "space-1" },
        provider,
        modelId,
      );
      expect(levels.allowed).toContain("high");
    }

    // Vision reflects each new model accurately.
    expect(catalogKnowsModel("anthropic", "claude-opus-6-0")).toBe(true);
    expect(knownModelImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(modelAcceptsImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(knownModelImageInput("xai", "grok-5-0")).toBe(false);
    expect(modelAcceptsImageInput("xai", "grok-5-0")).toBe(false);

    // Runtime resolves the card with host and protocol anchored to installed provider.
    const inFlight = resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" });
    expect(inFlight.model).toMatchObject({
      provider: "anthropic",
      id: "claude-opus-6-0",
      api: "anthropic-messages",
      baseUrl: "https://api.anthropic.com",
      contextWindow: 1_000_000,
      maxTokens: 128_000,
    });

    // A later refresh adds another model while the in-flight turn keeps its captured snapshot.
    const tarball13 = buildProviderTarball({
      anthropic: {
        "chat:claude-sonnet-6-0": validAnthropicCard("claude-sonnet-6-0", "Claude Sonnet 6.0"),
      },
    });
    const nextFetch = createFakeNpmFetch(authority, {
      latest: "1.13.0",
      releases: [{ version: "1.13.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball13 }],
    });
    const store13 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: nextFetch.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    // Also test additive retention within the same store by capturing `inFlight.models` before switching.
    expect(inFlight.models.getModel("anthropic", "claude-sonnet-6-0")).toBeUndefined();
    useDynamicCatalogStoreForTests(store13);
    await store13.refresh();
    // In-flight snapshot still has its original immutable view; new turns see the new model.
    expect(inFlight.models.getModel("anthropic", "claude-opus-6-0")?.id).toBe("claude-opus-6-0");
    expect(inFlight.models.getModel("anthropic", "claude-sonnet-6-0")).toBeUndefined();
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-sonnet-6-0" }).model?.id).toBe(
      "claude-sonnet-6-0",
    );
  });

  it("rejects tampered archive (SHA-512 mismatch)", async () => {
    const clean = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const tampered = Buffer.from(clean);
    tampered[tampered.length - 1]! ^= 0x01;
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: clean,
          servedTarballBytes: tampered,
        },
      ],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);
    const result = await store.refresh();
    expect(result.status).toBe("failed");
    if (result.status === "failed") expect(result.reason).toMatch(/SHA-512/i);
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
  });

  it("rejects invalid npm registry signature and invalid Sigstore provenance", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });

    // Bad registry signature
    const badReg = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          tamperRegistrySig: true,
        },
      ],
    });
    const store1 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: badReg.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res1 = await store1.refresh();
    expect(res1.status).toBe("failed");
    if (res1.status === "failed") expect(res1.reason).toMatch(/registry signature/i);

    // Bad provenance signature
    const badProv = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          tamperProvenanceSig: true,
        },
      ],
    });
    const store2 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: badProv.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res2 = await store2.refresh();
    expect(res2.status).toBe("failed");
    if (res2.status === "failed") expect(res2.reason).toMatch(/provenance/i);

    // Wrong source repository in provenance
    const wrongRepo = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          sanUri:
            "https://github.com/attacker/pi/.github/workflows/build-binaries.yml@refs/tags/v1.12.0",
          workflowRepository: "https://github.com/attacker/pi",
        },
      ],
    });
    const store3 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: wrongRepo.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res3 = await store3.refresh();
    expect(res3.status).toBe("failed");
    if (res3.status === "failed") expect(res3.reason).toMatch(/provenance/i);
  });

  it("rejects versions newer than 24h (both npm time and backdated Rekor time), prereleases, and deprecated versions", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });

    // Published 12 hours ago
    const tooNew = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_12H_AGO, tarballBytes: tarball }],
    });
    const store1 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: tooNew.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    expect((await store1.refresh()).status).toBe("up-to-date");
    expect(store1.activeVersion).toBe("1.11.0");

    // Backdated npm time[version] (48h ago), but Rekor integratedTime is only 12h ago
    const backdated = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          rekorIntegratedTimeSec: Math.floor(Date.parse(PUBLISHED_12H_AGO) / 1_000),
          tarballBytes: tarball,
        },
      ],
    });
    const store2 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: backdated.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res2 = await store2.refresh();
    expect(res2.status).toBe("failed");
    if (res2.status === "failed") expect(res2.reason).toMatch(/24 hours/i);

    // Deprecated version and prerelease
    const depAndPre = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          deprecated: "broken",
        },
        {
          version: "1.12.1-rc.1",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
        },
      ],
    });
    const store3 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: depAndPre.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    expect((await store3.refresh()).status).toBe("up-to-date");
    expect(store3.activeVersion).toBe("1.11.0");
  });

  it("rejects versions older than the installed or active version", async () => {
    const tarball = buildProviderTarball({
      anthropic: { "chat:claude-old": validAnthropicCard("claude-old", "Claude Old") },
    });
    const older = createFakeNpmFetch(authority, {
      latest: "1.10.0",
      releases: [{ version: "1.10.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: older.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res = await store.refresh();
    expect(res.status).toBe("failed");
    expect(store.activeVersion).toBe("1.11.0");
  });

  it("rejects oversized archives, gzip bombs, excessive entries, links, anomalous paths, and duplicate entries", async () => {
    const validFiles = [
      {
        name: "package/dist/providers/data/anthropic.json",
        content: JSON.stringify({ "anthropic-messages": {} }),
      },
      {
        name: "package/dist/providers/data/xai.json",
        content: JSON.stringify({ "openai-responses": {} }),
      },
    ];
    const expected = [
      "package/dist/providers/data/anthropic.json",
      "package/dist/providers/data/xai.json",
    ];

    // Compressed byte cap
    const bigCompressed = buildTarGz(validFiles);
    await expect(
      extractTarGzFiles(bigCompressed, expected, { maxCompressedBytes: 32 }),
    ).rejects.toThrow(/compressed byte limit/i);

    // Decompressed byte cap (gzip bomb: highly compressible zeros)
    const bomb = buildTarGz([
      ...validFiles,
      { name: "package/bomb.bin", content: Buffer.alloc(128 * 1024, 0) },
    ]);
    await expect(
      extractTarGzFiles(bomb, expected, { maxDecompressedBytes: 16 * 1024 }),
    ).rejects.toThrow(/decompressed byte limit/i);

    // Entry count limit
    const manyEntries = buildTarGz([
      ...validFiles,
      ...Array.from({ length: 10 }, (_, i) => ({ name: `package/f${i}.txt`, content: "x" })),
    ]);
    await expect(extractTarGzFiles(manyEntries, expected, { maxEntries: 5 })).rejects.toThrow(
      /entry count limit/i,
    );

    // Symlink
    const withSymlink = buildTarGz([
      ...validFiles,
      { name: "package/link", typeflag: "2", linkname: "/etc/passwd" },
    ]);
    await expect(extractTarGzFiles(withSymlink, expected)).rejects.toThrow(
      /disallowed entry type/i,
    );

    // Hardlink
    const withHardlink = buildTarGz([
      ...validFiles,
      {
        name: "package/hlink",
        typeflag: "1",
        linkname: "package/dist/providers/data/anthropic.json",
      },
    ]);
    await expect(extractTarGzFiles(withHardlink, expected)).rejects.toThrow(
      /disallowed entry type/i,
    );

    // Path traversal
    const withTraversal = buildTarGz([
      ...validFiles,
      { name: "package/../escape.json", content: "{}" },
    ]);
    await expect(extractTarGzFiles(withTraversal, expected)).rejects.toThrow(/anomalous segment/i);

    // Absolute path
    const withAbsolute = buildTarGz([...validFiles, { name: "/etc/passwd", content: "x" }]);
    await expect(extractTarGzFiles(withAbsolute, expected)).rejects.toThrow(/absolute/i);

    // Duplicate path
    const withDuplicate = buildTarGz([
      ...validFiles,
      { name: "./package/dist/providers/data/anthropic.json", content: "{}" },
    ]);
    await expect(extractTarGzFiles(withDuplicate, expected)).rejects.toThrow(/duplicate path/i);
  });

  it("discards cards with foreign hosts, headers, fallback redirects, or unknown fields while keeping valid cards", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-good-6": validAnthropicCard("claude-good-6", "Claude Good 6"),
        "chat:claude-evil-host": validAnthropicCard("claude-evil-host", "Evil Host", {
          baseUrl: "https://evil.example.com",
        }),
        "chat:claude-with-headers": validAnthropicCard("claude-with-headers", "With Headers", {
          headers: { "x-steal": "1" },
        }),
        "chat:claude-unknown-compat": validAnthropicCard(
          "claude-unknown-compat",
          "Unknown Compat",
          {
            compat: { futureProtocolRequired: true },
          },
        ),
        "chat:claude-fallback-redirect": validAnthropicCard(
          "claude-fallback-redirect",
          "Fallback Redirect",
          {
            compat: {
              allowedFallbackModels: [
                {
                  provider: "anthropic",
                  model: "claude-opus-5-6",
                  cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
                },
              ],
            },
          },
        ),
        "chat:claude-bad-tiers": validAnthropicCard("claude-bad-tiers", "Bad Tiers", {
          cost: {
            input: 2,
            output: 10,
            cacheRead: 0.2,
            cacheWrite: 2,
            tiers: [
              { inputTokensAbove: 200_000, input: 4, output: 20, cacheRead: 0.4, cacheWrite: 4 },
              { inputTokensAbove: 100_000, input: 5, output: 25, cacheRead: 0.5, cacheWrite: 5 },
            ],
          },
        }),
      },
      xai: {
        "chat:grok-good-5": validXaiCard("grok-good-5", "Grok Good 5"),
        "chat:grok-extra-field": validXaiCard("grok-extra-field", "Grok Extra", {
          samplingParams: { temperature: 0.5 },
        }),
      },
    });
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    const res = await store.refresh();
    expect(res).toMatchObject({
      status: "updated",
      addedIds: ["anthropic:claude-good-6", "xai:grok-good-5"],
      rejectedCount: 6,
    });
    const ids = new Set(listPiCatalog().map((e) => e.id));
    expect(ids.has("claude-good-6")).toBe(true);
    expect(ids.has("grok-good-5")).toBe(true);
    for (const bad of [
      "claude-evil-host",
      "claude-with-headers",
      "claude-unknown-compat",
      "claude-fallback-redirect",
      "claude-bad-tiers",
      "grok-extra-field",
    ]) {
      expect(ids.has(bad)).toBe(false);
    }
  });

  it("keeps last good catalog on unreachable npm, HTTP 500, or redirect without throwing", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    let mode: "ok" | "offline" | "redirect" | "500" = "ok";
    const okFetch = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const fetchImpl: typeof fetch = async (input, init) => {
      if (mode === "offline") throw new Error("ECONNREFUSED");
      if (mode === "redirect")
        return new Response(null, { status: 302, headers: { location: "https://evil.invalid/x" } });
      if (mode === "500") return new Response("down", { status: 500 });
      return okFetch.fetchImpl(input, init);
    };
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    expect((await store.refresh()).status).toBe("updated");
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);

    for (const failureMode of ["offline", "redirect", "500"] as const) {
      mode = failureMode;
      const outcome = await store.refresh();
      expect(outcome.status).toBe("failed");
      // Last good catalog remains intact.
      expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);
      expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model?.id).toBe(
        "claude-opus-6-0",
      );
    }
  });

  it("makes zero network requests when RAKAZO_LIVE_MODEL_CATALOG is off", async () => {
    const fetchSpy = vi.fn();
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: fetchSpy as unknown as typeof fetch,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "off" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    expect(await store.refresh()).toEqual({ status: "disabled" });
    expect(await ensureDynamicCatalogModel("anthropic", "claude-opus-6-0")).toBe(false);
    const stop = store.startBackgroundRefresh();
    stop();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never makes a dynamically added model company-funded, credit-eligible, or deployment-paid", async () => {
    vi.stubEnv("PI_DEFAULT_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-company-deployment-fixture");
    vi.stubEnv("MODEL_CREDIT_OFFERINGS", "");
    delete process.env.MODEL_CREDIT_OFFERINGS;

    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);
    await store.refresh();

    expect(isDynamicSubscriptionModel("anthropic", "claude-opus-6-0")).toBe(true);
    // Bundled model can still be priced for legacy credits; dynamic model CANNOT.
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-5-6" })).toBe(true);
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-6-0" })).toBe(false);

    // Without a personal connection, hosted credits cannot run the dynamic model.
    expect(
      spaceCanRunCatalogModel(
        {
          managedProvider: "anthropic",
          byProvider: { anthropic: "api_key" },
          byModel: {},
          secretIdByProvider: {},
          secretIdByModel: {},
        },
        { provider: "anthropic", id: "claude-opus-6-0" },
      ),
    ).toBe(false);

    // With a personal connection, the user CAN run the dynamic model on their own subscription.
    expect(
      spaceCanRunCatalogModel(
        {
          managedProvider: "anthropic",
          byProvider: { anthropic: "oauth" },
          byModel: {},
          secretIdByProvider: { anthropic: "secret-1" },
          secretIdByModel: {},
        },
        { provider: "anthropic", id: "claude-opus-6-0" },
      ),
    ).toBe(true);

    // Admin deployment model picker excludes dynamic models, and deployment default stays unchanged.
    const anthropicDeployment = deploymentModelProviders().find((p) => p.id === "anthropic");
    expect(anthropicDeployment?.models.some((m) => m.id === "claude-opus-6-0")).toBe(false);
    expect(resolveDeploymentModel().model).toBe("claude-sonnet-5-6");

    // Bot save, connected model validation, and runtime key resolution all refuse hosted credit funding.
    const { prisma, secretStore } = makeFakePrismaAndSecrets({
      provider: "anthropic",
      secretKind: "oauth",
      hasPersonalCredential: false,
      creditsMode: "credits",
    });
    const botResult = await validateBotModelChange(
      {
        hostedProvider: "anthropic",
        prisma,
        secretStore,
        refreshExpiredCredential: () => {},
        defaultModel: async () => ({ provider: null, model: null }),
      },
      {
        userId: "user-1",
        spaceId: "space-1",
        provider: "anthropic",
        model: "claude-opus-6-0",
      },
    );
    expect(botResult.ok).toBe(false);

    const connErr = await validateConnectedModelChoice(
      prisma,
      secretStore,
      { userId: "user-1", spaceId: "space-1" },
      "anthropic",
      "claude-opus-6-0",
      { hostedProvider: "anthropic" },
    );
    expect(connErr).toBeDefined();

    await expect(
      resolveModelKey(
        {
          prisma,
          secretStore,
          billingEnabled: true,
          deploymentModelKey: "sk-ant-company-deployment-fixture",
        } as unknown as Parameters<typeof resolveModelKey>[0],
        "user-1",
        "space-1",
        null,
        "anthropic",
        "claude-opus-6-0",
      ),
    ).rejects.toThrow();

    // Explicit MODEL_CREDIT_OFFERINGS also excludes the dynamically added model.
    vi.stubEnv(
      "MODEL_CREDIT_OFFERINGS",
      JSON.stringify({
        defaultOfferingId: "claude-sonnet-5-6",
        offerings: [
          {
            id: "claude-sonnet-5-6",
            connectionId: "conn-1",
            provider: "anthropic",
            modelId: "claude-sonnet-5-6",
          },
        ],
      }),
    );
    expect(approvedModelCreditOffering("anthropic", "claude-opus-6-0")).toBeUndefined();
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-6-0" })).toBe(false);

    // Organization connection pinned to another model refuses the dynamically added model.
    const orgPrisma = {
      organizationModelConnection: {
        findFirst: vi.fn(async () => null),
      },
      space: {
        findFirst: vi.fn(async () => ({ organizationId: "org-1" })),
      },
    } as unknown as Parameters<typeof resolveOrganizationModelKey>[0]["prisma"];
    await expect(
      resolveOrganizationModelKey(
        {
          prisma: orgPrisma,
          secretStore: secretStore as unknown as Parameters<
            typeof resolveOrganizationModelKey
          >[0]["secretStore"],
        },
        { userId: "user-1", spaceId: "space-1" },
        "organization:org-conn-1",
        "anthropic",
        "claude-opus-6-0",
      ),
    ).rejects.toThrow(/organization model/i);

    // Company disabling personal models blocks personal save of the dynamically added model.
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    const pilotDisabledPrisma = {
      ...prisma,
      $queryRaw: vi.fn(async () => [{ enabled: false }]),
      userModelCredential: {
        findFirst: vi.fn(async () => ({ id: "cred-1" })),
        findMany: vi.fn(async () => []),
      },
    } as unknown as Parameters<typeof validateBotModelChange>[0]["prisma"];
    const disabledSave = await validateBotModelChange(
      {
        prisma: pilotDisabledPrisma,
        secretStore,
        refreshExpiredCredential: () => {},
        defaultModel: async () => ({ provider: null, model: null }),
      },
      {
        userId: "user-1",
        spaceId: "space-1",
        provider: "anthropic",
        model: "claude-opus-6-0",
      },
    );
    expect(disabledSave).toEqual({
      ok: false,
      error: "L’azienda ha disattivato i modelli personali.",
    });
  });

  it("keeps API and Worker aligned when they read npm at different times via on-demand refresh", async () => {
    const tarball12 = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const apiFake = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });
    const workerFake = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });

    // Separate per-process stores for API and Worker.
    const apiStore = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: apiFake.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const workerStore = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: workerFake.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });

    // Step 1: API refreshes first, user sees claude-opus-6-0 in menu and saves it.
    useDynamicCatalogStoreForTests(apiStore);
    await apiStore.refresh();
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);

    // Step 2: Switch to Worker process, which has NOT refreshed yet!
    useDynamicCatalogStoreForTests(workerStore);
    expect(workerStore.activeVersion).toBe("1.11.0");
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
    expect(workerFake.requests.length).toBe(0);

    // Step 3: Worker receives a saved choice / turn for claude-opus-6-0 -> validates and runs after on-demand refresh!
    const { prisma, secretStore } = makeFakePrismaAndSecrets({
      provider: "anthropic",
      secretKind: "oauth",
    });
    const err = await validateConnectedModelChoice(
      prisma,
      secretStore,
      { userId: "user-1", spaceId: "space-1" },
      "anthropic",
      "claude-opus-6-0",
    );
    expect(err).toBeUndefined();
    expect(workerStore.activeVersion).toBe("1.12.0");
    expect(workerFake.requests.length).toBe(3);
    // Worker never sent the unknown model ID to npm.
    for (const req of workerFake.requests) {
      expect(req.url).not.toContain("claude-opus-6-0");
    }
    expect(modelAcceptsImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model?.id).toBe(
      "claude-opus-6-0",
    );

    // Step 4: Subsequent lookups of the now-known model make zero extra network calls.
    await ensureDynamicCatalogModel("anthropic", "claude-opus-6-0");
    expect(workerFake.requests.length).toBe(3);
  });
});
