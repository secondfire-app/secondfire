import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_UPDATES_MANIFEST_PATH, mountPilotMobileUpdates } from "./mobile-updates.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-mobile-updates-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

const LEGACY_MOBILE_UPDATES_ENV = "KOALA_MOBILE_UPDATES_DIR";

describe("mountPilotMobileUpdates", () => {
  it("returns 404 when SECONDFIRE_MOBILE_UPDATES_DIR is not configured", async () => {
    vi.stubEnv("SECONDFIRE_MOBILE_UPDATES_DIR", "");
    vi.stubEnv(LEGACY_MOBILE_UPDATES_ENV, "");
    const app = new Hono();
    mountPilotMobileUpdates(app, { rootDir: "" });

    const res = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
      },
    });
    expect(res.status).toBe(404);
  });

  it("reads SECONDFIRE_MOBILE_UPDATES_DIR with fallback to the legacy env var", async () => {
    const rootDir = await makeTempDir();
    const app = new Hono();
    mountPilotMobileUpdates(app);

    vi.stubEnv("SECONDFIRE_MOBILE_UPDATES_DIR", rootDir);
    vi.stubEnv(LEGACY_MOBILE_UPDATES_ENV, "");
    const fromNew = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
      },
    });
    expect(fromNew.status).toBe(204);

    vi.stubEnv("SECONDFIRE_MOBILE_UPDATES_DIR", "");
    vi.stubEnv(LEGACY_MOBILE_UPDATES_ENV, rootDir);
    const fromOld = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
      },
    });
    expect(fromOld.status).toBe(204);
  });

  it("returns 204 with protocol headers when no release exists for the runtime version", async () => {
    const rootDir = await makeTempDir();
    const app = new Hono();
    mountPilotMobileUpdates(app, { rootDir });

    const res = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
        "expo-channel-name": "pilot",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("expo-protocol-version")).toBe("1");
    expect(res.headers.get("expo-sfv-version")).toBe("0");
  });

  it("serves the exact signed manifest bytes and verifiable signature", async () => {
    const rootDir = await makeTempDir();
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const releaseDir = path.join(rootDir, "pilot", "ios", "1.0.32", "2026-12-20T10-15-00Z");
    await mkdir(releaseDir, { recursive: true });

    const manifestText = JSON.stringify(
      {
        id: "11111111-2222-4333-8444-555555555555",
        createdAt: "2026-12-20T10:15:00.000Z",
        runtimeVersion: "1.0.32",
        launchAsset: {
          hash: "abc",
          key: "bundle-key",
          contentType: "application/javascript",
          url: "https://secondfire.app/downloads/mobile/pilot/ios/1.0.32/2026-12-20T10-15-00Z/bundles/ios.hbc",
        },
        assets: [],
        metadata: {},
        extra: {},
      },
      null,
      2,
    );
    const sigBase64 = createSign("RSA-SHA256")
      .update(manifestText, "utf8")
      .sign(privateKey, "base64");
    const sigHeader = `sig="${sigBase64}", keyid="main", alg="rsa-v1_5-sha256"`;

    await writeFile(path.join(releaseDir, "manifest.json"), manifestText, "utf8");
    await writeFile(path.join(releaseDir, "manifest.sig"), `${sigHeader}\n`, "utf8");
    await writeFile(
      path.join(rootDir, "pilot", "ios", "1.0.32", "current.json"),
      JSON.stringify({ release: "2026-12-20T10-15-00Z" }),
      "utf8",
    );

    const app = new Hono();
    mountPilotMobileUpdates(app, { rootDir });

    const res = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
        "expo-channel-name": "pilot",
        "expo-expect-signature": 'sig, keyid="main", alg="rsa-v1_5-sha256"',
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/expo+json; charset=utf-8");
    expect(res.headers.get("expo-protocol-version")).toBe("1");
    expect(res.headers.get("expo-sfv-version")).toBe("0");
    expect(res.headers.get("expo-signature")).toBe(sigHeader);

    const body = await res.text();
    expect(body).toBe(manifestText);
    const match = res.headers.get("expo-signature")?.match(/sig="([^"]+)"/);
    expect(match?.[1]).toBe(sigBase64);
    expect(
      createVerify("RSA-SHA256").update(body, "utf8").verify(publicKey, match![1], "base64"),
    ).toBe(true);
  });

  it("serves a signed rollBackToEmbedded directive as multipart/mixed and fails closed if unsigned", async () => {
    const rootDir = await makeTempDir();
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const releaseDir = path.join(rootDir, "pilot", "ios", "fp-1234", "rollback-2026-12-20");
    await mkdir(releaseDir, { recursive: true });

    const directiveText = `${JSON.stringify(
      {
        type: "rollBackToEmbedded",
        parameters: { commitTime: "2026-12-20T12:00:00.000Z" },
      },
      null,
      2,
    )}\n`;
    const sigBase64 = createSign("RSA-SHA256")
      .update(directiveText, "utf8")
      .sign(privateKey, "base64");
    const sigHeader = `sig="${sigBase64}", keyid="main", alg="rsa-v1_5-sha256"`;

    await writeFile(path.join(releaseDir, "directive.json"), directiveText, "utf8");
    await writeFile(path.join(releaseDir, "directive.sig"), `${sigHeader}\n`, "utf8");
    await writeFile(
      path.join(rootDir, "pilot", "ios", "fp-1234", "current.json"),
      JSON.stringify({
        kind: "directive",
        directive: "rollBackToEmbedded",
        release: "rollback-2026-12-20",
      }),
      "utf8",
    );

    const app = new Hono();
    mountPilotMobileUpdates(app, { rootDir });

    const res = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "fp-1234",
        "expo-channel-name": "pilot",
      },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^multipart\/mixed; boundary=/);
    expect(res.headers.get("expo-protocol-version")).toBe("1");
    expect(res.headers.get("expo-sfv-version")).toBe("0");

    const raw = await res.text();
    expect(raw).toContain('Content-Disposition: form-data; name="directive"');
    expect(raw).toContain(`expo-signature: ${sigHeader}`);
    expect(raw).toContain(directiveText);

    const partBody = raw.split("\r\n\r\n")[1]?.split("\r\n--")[0] ?? "";
    expect(partBody).toBe(directiveText);
    expect(
      createVerify("RSA-SHA256").update(partBody, "utf8").verify(publicKey, sigBase64, "base64"),
    ).toBe(true);

    // Removing directive.sig must fail closed with 500.
    await rm(path.join(releaseDir, "directive.sig"));
    const unsigned = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "ios",
        "expo-runtime-version": "fp-1234",
      },
    });
    expect(unsigned.status).toBe(500);
  });

  it("rejects traversal headers, non-ios platforms, unsupported protocol versions, and unsigned releases", async () => {
    const rootDir = await makeTempDir();
    const app = new Hono();
    mountPilotMobileUpdates(app, { rootDir });

    const badRuntime = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: { "expo-platform": "ios", "expo-runtime-version": "../etc" },
    });
    expect(badRuntime.status).toBe(400);

    const badChannel = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
        "expo-channel-name": "../pilot",
      },
    });
    expect(badChannel.status).toBe(400);

    const android = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: { "expo-platform": "android", "expo-runtime-version": "1.0.32" },
    });
    expect(android.status).toBe(404);

    const oldProto = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: {
        "expo-protocol-version": "0",
        "expo-platform": "ios",
        "expo-runtime-version": "1.0.32",
      },
    });
    expect(oldProto.status).toBe(406);

    // Unsigned release must fail closed with 500.
    const releaseDir = path.join(rootDir, "pilot", "ios", "1.0.32", "unsigned-release");
    await mkdir(releaseDir, { recursive: true });
    await writeFile(path.join(releaseDir, "manifest.json"), '{"id":"x"}', "utf8");
    await writeFile(
      path.join(rootDir, "pilot", "ios", "1.0.32", "current.json"),
      JSON.stringify({ release: "unsigned-release" }),
      "utf8",
    );
    const unsigned = await app.request(MOBILE_UPDATES_MANIFEST_PATH, {
      headers: { "expo-platform": "ios", "expo-runtime-version": "1.0.32" },
    });
    expect(unsigned.status).toBe(500);
  });
});
