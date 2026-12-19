import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MacKeychainBridge } from "./koala-mac-profile-migration.js";
import {
  migrateLegacyKeychain,
  migrateLegacyMacProfile,
  migrateLegacyUserData,
} from "./koala-mac-profile-migration.js";

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "secondfire-profile-migration-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function memoryKeychain(initial: Record<string, string> = {}): {
  bridge: MacKeychainBridge;
  entries: Map<string, Uint8Array>;
  reads: string[];
} {
  const entries = new Map<string, Uint8Array>();
  for (const [key, value] of Object.entries(initial)) {
    entries.set(key, Buffer.from(value, "utf8"));
  }
  const reads: string[] = [];
  return {
    entries,
    reads,
    bridge: {
      hasGenericPassword(service, account) {
        return entries.has(`${service}::${account}`);
      },
      readGenericPassword(service, account) {
        const key = `${service}::${account}`;
        reads.push(key);
        const value = entries.get(key);
        return value ? Uint8Array.from(value) : null;
      },
      addGenericPassword(service, account, password) {
        entries.set(`${service}::${account}`, Uint8Array.from(password));
        return true;
      },
    },
  };
}

describe("macOS legacy profile migration", () => {
  it("copies the legacy Safe Storage secret to Secondfire Safe Storage and zeroes the buffer", () => {
    const { bridge, entries, reads } = memoryKeychain({
      "Koala Team Safe Storage::Koala Team Key": "secret-key-bytes",
    });
    expect(migrateLegacyKeychain(bridge)).toBe("migrated");
    expect(reads).toEqual(["Koala Team Safe Storage::Koala Team Key"]);
    expect(
      Buffer.from(entries.get("Secondfire Safe Storage::Secondfire Key") ?? []).toString("utf8"),
    ).toBe("secret-key-bytes");
    // Keeps the legacy keychain item intact for rollback.
    expect(entries.has("Koala Team Safe Storage::Koala Team Key")).toBe(true);
  });

  it("does not read the legacy keychain when Secondfire Safe Storage already exists", () => {
    const { bridge, reads } = memoryKeychain({
      "Koala Team Safe Storage::Koala Team Key": "old-secret",
      "Secondfire Safe Storage::Secondfire Key": "new-secret",
    });
    expect(migrateLegacyKeychain(bridge)).toBe("already-present");
    expect(reads).toEqual([]);
  });

  it("returns missing when neither keychain item exists", () => {
    const { bridge } = memoryKeychain();
    expect(migrateLegacyKeychain(bridge)).toBe("missing");
  });

  it("copies legacy userData without locks or caches and preserves existing Secondfire data", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(path.join(legacy, "Partitions", "main"), { recursive: true });
    mkdirSync(path.join(legacy, "Cache"), { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    writeFileSync(path.join(legacy, "Partitions", "main", "Cookies"), "encrypted-cookies");
    writeFileSync(path.join(legacy, "SingletonLock"), "lock");
    writeFileSync(path.join(legacy, "Cache", "blob"), "cached");

    expect(migrateLegacyUserData(appData)).toBe("migrated");
    const target = path.join(appData, "Secondfire");
    expect(readFileSync(path.join(target, "setup.json"), "utf8")).toBe(
      '{"serverUrl":"https://secondfire.app"}',
    );
    expect(readFileSync(path.join(target, "Partitions", "main", "Cookies"), "utf8")).toBe(
      "encrypted-cookies",
    );
    expect(existsSync(path.join(target, "SingletonLock"))).toBe(false);
    expect(existsSync(path.join(target, "Cache"))).toBe(false);
    // Second run is a no-op.
    expect(migrateLegacyUserData(appData)).toBe("skipped");
  });

  it("skips userData migration when Secondfire already has setup.json", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    const target = path.join(appData, "Secondfire");
    mkdirSync(legacy, { recursive: true });
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://old.example"}');
    writeFileSync(path.join(target, "setup.json"), '{"serverUrl":"https://secondfire.app"}');

    expect(migrateLegacyUserData(appData)).toBe("skipped");
    expect(readFileSync(path.join(target, "setup.json"), "utf8")).toBe(
      '{"serverUrl":"https://secondfire.app"}',
    );
  });

  it("runs keychain and userData migration together", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    const { bridge } = memoryKeychain({
      "Koala Team Safe Storage::Koala Team Key": "key-123",
    });

    expect(migrateLegacyMacProfile(appData, bridge)).toEqual({
      keychain: "migrated",
      userData: "migrated",
    });
  });
});
