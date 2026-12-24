import { createHash, generateKeyPairSync, sign as signCrypto } from "node:crypto";
import { gzipSync } from "node:zlib";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { toTrustMaterial } from "@sigstore/verify";
import { vi } from "vitest";
import { serializeModelSecret } from "../../../models/model-secret.js";
import type { validateConnectedModelChoice } from "../../../models/model-selection.js";
import { DynamicCatalogStore } from "./secondfire-dynamic-catalog.js";
import type { NpmRegistryKey, SigstoreTrustBundle } from "./secondfire-npm-verify.js";
import {
  expectedAttestationsUrl,
  expectedPackagePurl,
  expectedPackumentUrl,
  expectedTarballUrl,
  PI_AI_EXPECTED_OIDC_ISSUER,
  PI_AI_EXPECTED_REPOSITORY,
  PI_AI_PACKAGE_NAME,
  SLSA_PROVENANCE_PREDICATE_TYPE,
} from "./secondfire-npm-verify.js";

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

export function buildTarGz(entries: TarFixtureEntry[]): Buffer {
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

export function createCryptoAuthority() {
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
    /** Adds a second log entry whose time carries no signature. */
    unsignedLogEntry?: boolean;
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

    // 5. Log entries proven to be in a one-entry log, which says nothing about their time
    const logEntry = (body: Buffer) => {
      const root = createHash("sha256")
        .update(Buffer.concat([Buffer.from([0]), body]))
        .digest("base64");
      const note = `rekor.test.invalid\n1\n${root}\n`;
      const noteSig = signCrypto("sha256", Buffer.from(note, "utf8"), rekorKeyPair.privateKey);
      const hintedSig = Buffer.concat([rekorLogId.subarray(0, 4), noteSig]).toString("base64");
      return {
        logIndex: "42",
        logId: { keyId: rekorLogId.toString("base64") },
        kindVersion: { kind: "dsse", version: "0.0.1" },
        integratedTime: String(integratedSec),
        inclusionProof: {
          logIndex: "0",
          rootHash: root,
          treeSize: "1",
          hashes: [],
          checkpoint: { envelope: `${note}\n\u2014 rekor.test.invalid ${hintedSig}\n` },
        },
        canonicalizedBody: body.toString("base64"),
      };
    };

    const attestationsPayload = {
      attestations: [
        {
          predicateType: SLSA_PROVENANCE_PREDICATE_TYPE,
          bundle: {
            mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
            verificationMaterial: {
              certificate: { rawBytes: leafCertDer.toString("base64") },
              tlogEntries: [
                {
                  ...logEntry(tlogBody),
                  inclusionPromise: { signedEntryTimestamp: setSig.toString("base64") },
                },
                ...(opts.unsignedLogEntry ? [logEntry(Buffer.from(`${tlogBody} `))] : []),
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

export function validAnthropicCard(
  id: string,
  name: string,
  overrides: Record<string, unknown> = {},
) {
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

export function validXaiCard(id: string, name: string, overrides: Record<string, unknown> = {}) {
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

export function buildProviderTarball(opts: {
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
  /** Adds a second log entry whose time carries no signature. */
  unsignedLogEntry?: boolean;
}

export function createFakeNpmFetch(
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

export function makeFakePrismaAndSecrets(opts: {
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

export const NOW_MS = Date.parse("2026-12-23T18:00:00Z");
export const PUBLISHED_48H_AGO = "2026-12-21T18:00:00Z";

/** A process of its own reading a fake npm that has published `releases`, newest last. */
export function catalogProcess(
  authority: ReturnType<typeof createCryptoAuthority>,
  releases: Array<
    Partial<FakeReleaseSpec> & {
      version: string;
      anthropic?: Record<string, unknown>;
      xai?: Record<string, unknown>;
    }
  >,
  options: ConstructorParameters<typeof DynamicCatalogStore>[0] = {},
) {
  const npm = createFakeNpmFetch(authority, {
    latest: releases.at(-1)?.version ?? "1.11.0",
    releases: releases.map(({ anthropic, xai, ...release }) => ({
      publishedAtIso: PUBLISHED_48H_AGO,
      tarballBytes: buildProviderTarball({ anthropic, xai }),
      ...release,
    })),
  });
  const store = new DynamicCatalogStore({
    installedVersion: "1.11.0",
    fetchImpl: npm.fetchImpl,
    now: () => NOW_MS,
    env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
    trust: () => authority.trust,
    ...options,
  });
  return { store, requests: npm.requests, fetchImpl: npm.fetchImpl };
}

export const claudeOpus6 = {
  "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
};
export const grok5 = { "chat:grok-5-0": validXaiCard("grok-5-0", "Grok 5.0") };
