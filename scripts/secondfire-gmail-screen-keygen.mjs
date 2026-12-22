#!/usr/bin/env node
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { chmodSync, closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_GOOGLE_JWKS_KEYS = 8;
const AUDIENCE_PATTERN =
  /^\/\/iam\.googleapis\.com\/projects\/[0-9]{1,20}\/locations\/global\/workloadIdentityPools\/[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?\/providers\/[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const SERVICE_ACCOUNT_PATTERN = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.gserviceaccount\.com$/;
const SUBJECT_PATTERN = /^[A-Za-z0-9._:@/-]{1,128}$/;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

function validateIssuer(raw) {
  const trimmed = raw.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("--issuer must be a valid https:// URL");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    trimmed.length > 256
  ) {
    throw new Error(
      "--issuer must be a clean https:// URL without credentials, query, or fragment",
    );
  }
  return trimmed;
}

function defaultKeyId() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `sf-gmail-screen-${day}-${randomBytes(4).toString("hex")}`;
}

function stripPrivateJwkFields(jwk) {
  const out = {};
  for (const [k, v] of Object.entries(jwk)) {
    if (k === "d" || k === "p" || k === "q" || k === "dp" || k === "dq" || k === "qi") continue;
    out[k] = v;
  }
  return out;
}

/**
 * Generates a Workload Identity Federation keypair, writes the closed-schema private credentials
 * file with mode 0600, and returns ONLY the public JWKS document for Google Cloud.
 */
export function generateWorkloadIdentityKeypair(options) {
  const audience = String(options.audience ?? "").trim();
  if (!AUDIENCE_PATTERN.test(audience)) {
    throw new Error(
      "--audience must match //iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>",
    );
  }
  const issuer = validateIssuer(String(options.issuer ?? ""));
  const subject = String(options.subject ?? "secondfire-gmail-screen").trim();
  if (!SUBJECT_PATTERN.test(subject)) {
    throw new Error("--subject must be 1..128 safe ASCII characters");
  }
  const serviceAccountEmail = String(options.serviceAccountEmail ?? "").trim();
  if (!SERVICE_ACCOUNT_PATTERN.test(serviceAccountEmail)) {
    throw new Error(
      "--service-account must be a Google service account email (*.gserviceaccount.com)",
    );
  }
  const keyId = String(options.keyId ?? defaultKeyId()).trim();
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new Error("--key-id must be 1..128 characters matching [A-Za-z0-9._-]");
  }
  const alg = options.alg ?? "RS256";
  if (alg !== "RS256" && alg !== "ES256") {
    throw new Error("--alg must be RS256 or ES256");
  }

  const pair =
    alg === "ES256"
      ? generateKeyPairSync("ec", { namedCurve: "P-256" })
      : generateKeyPairSync("rsa", { modulusLength: 2048 });

  const privateKeyPem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const rawPublicJwk = pair.publicKey.export({ format: "jwk" });
  const publicJwk = {
    ...stripPrivateJwkFields(rawPublicJwk),
    kid: keyId,
    use: "sig",
    alg,
  };

  let existingKeys = [];
  if (options.mergeJwks) {
    const parsed = JSON.parse(readFileSync(options.mergeJwks, "utf8"));
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.keys)) {
      throw new Error("--merge-jwks must point to a valid JWKS JSON file with a keys array");
    }
    existingKeys = parsed.keys.filter((k) => k && typeof k === "object" && k.kid !== keyId);
  }

  const keys = [...existingKeys, publicJwk];
  if (keys.length > MAX_GOOGLE_JWKS_KEYS) {
    throw new Error(
      `JWKS would contain ${keys.length} keys, exceeding Google Cloud's limit of ${MAX_GOOGLE_JWKS_KEYS}; remove an old key before rotating`,
    );
  }

  const credentials = {
    type: "secondfire_workload_identity",
    audience,
    issuer,
    subject,
    serviceAccountEmail,
    keyId,
    privateKey: privateKeyPem,
  };
  const credentialsJson = `${JSON.stringify(credentials, null, 2)}\n`;
  const credentialsPath = resolve(options.credentialsOut);

  const flags = options.force ? "w" : "wx";
  const fd = openSync(credentialsPath, flags, 0o600);
  try {
    writeFileSync(fd, credentialsJson, "utf8");
  } finally {
    closeSync(fd);
  }
  if (process.platform !== "win32") {
    chmodSync(credentialsPath, 0o600);
  }

  const jwks = { keys };
  let jwksPath;
  if (options.jwksOut) {
    jwksPath = resolve(options.jwksOut);
    writeFileSync(jwksPath, `${JSON.stringify(jwks, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o644,
    });
  }

  return { credentialsPath, jwksPath, keyId, jwks };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }
    if (token === "--force") {
      args.force = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument: ${token}`);
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Missing value for ${token}`);
    }
    args[token.slice(2)] = next;
    i += 1;
  }
  return args;
}

const USAGE = `Usage: node scripts/secondfire-gmail-screen-keygen.mjs \\
  --credentials-out <private-credentials.json> \\
  --audience <//iam.googleapis.com/projects/<num>/locations/global/workloadIdentityPools/<pool>/providers/<provider>> \\
  --issuer <https://your-issuer.example> \\
  --service-account <sa@project.iam.gserviceaccount.com> \\
  [--jwks-out <public-jwks.json>] \\
  [--merge-jwks <existing-jwks.json>] \\
  [--subject <secondfire-gmail-screen>] \\
  [--key-id <kid>] \\
  [--alg RS256|ES256] \\
  [--force]

Writes the private credentials file with mode 0600 and outputs ONLY the public JWKS JSON.`;

function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  for (const required of ["credentials-out", "audience", "issuer", "service-account"]) {
    if (typeof args[required] !== "string" || !args[required].trim()) {
      throw new Error(`Missing required option --${required}\n\n${USAGE}`);
    }
  }
  const result = generateWorkloadIdentityKeypair({
    credentialsOut: String(args["credentials-out"]),
    jwksOut: typeof args["jwks-out"] === "string" ? args["jwks-out"] : undefined,
    mergeJwks: typeof args["merge-jwks"] === "string" ? args["merge-jwks"] : undefined,
    audience: String(args.audience),
    issuer: String(args.issuer),
    subject: typeof args.subject === "string" ? args.subject : undefined,
    serviceAccountEmail: String(args["service-account"]),
    keyId: typeof args["key-id"] === "string" ? args["key-id"] : undefined,
    alg: typeof args.alg === "string" ? args.alg : "RS256",
    force: args.force === true,
  });
  process.stderr.write(
    `Private credentials written (mode 0600) to ${result.credentialsPath} (kid=${result.keyId}).\n`,
  );
  if (result.jwksPath) {
    process.stderr.write(`Public JWKS written to ${result.jwksPath}.\n`);
  }
  process.stdout.write(`${JSON.stringify(result.jwks, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
