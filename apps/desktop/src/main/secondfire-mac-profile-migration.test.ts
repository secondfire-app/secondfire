import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MacKeychainBridge } from "./secondfire-mac-profile-migration.js";
import {
  migrateLegacyKeychain,
  migrateLegacyMacPreferences,
  migrateLegacyMacProfile,
  migrateLegacyPageAppsBundles,
  migrateLegacyPageAppsData,
  migrateLegacyUserData,
} from "./secondfire-mac-profile-migration.js";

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
  it("copies the legacy Safe Storage secret to Secondfire Safe Storage", () => {
    const { bridge, entries, reads } = memoryKeychain({
      "Koala Team Safe Storage::Koala Team Key": "secret-key-bytes",
    });
    expect(migrateLegacyKeychain(bridge)).toBe("migrated");
    expect(reads).toEqual(["Koala Team Safe Storage::Koala Team Key"]);
    expect(
      Buffer.from(entries.get("Secondfire Safe Storage::Secondfire Key") ?? []).toString("utf8"),
    ).toBe("secret-key-bytes");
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

  it("still migrates userData when Secondfire Safe Storage already exists", () => {
    const root = makeTempDir();
    const appData = path.join(root, "Application Support");
    const home = path.join(root, "home");
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    const { bridge } = memoryKeychain({
      "Secondfire Safe Storage::Secondfire Key": "already-there",
    });

    expect(migrateLegacyMacProfile(appData, home, bridge)).toEqual({
      keychain: "already-present",
      userData: "migrated",
      pageAppsData: "skipped",
      pageAppsBundles: "skipped",
      preferences: "skipped",
    });
    expect(readFileSync(path.join(appData, "Secondfire", "setup.json"), "utf8")).toBe(
      '{"serverUrl":"https://secondfire.app"}',
    );
  });

  it("returns missing when neither keychain item exists", () => {
    const { bridge } = memoryKeychain();
    expect(migrateLegacyKeychain(bridge)).toBe("missing");
  });

  it("atomically copies legacy userData without locks or caches and uses .profile-migrated", () => {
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
    expect(existsSync(path.join(target, ".profile-migrated"))).toBe(true);
    expect(existsSync(path.join(target, "SingletonLock"))).toBe(false);
    expect(existsSync(path.join(target, "Cache"))).toBe(false);
    expect(migrateLegacyUserData(appData)).toBe("skipped");
  });

  it("leaves target untouched when a copy fails mid-way so the next launch retries cleanly", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    writeFileSync(path.join(legacy, "Cookies"), "cookies-data");

    const failed = migrateLegacyUserData(appData, {
      copyDir: (_src, dst) => {
        writeFileSync(path.join(dst, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
        throw new Error("ENOSPC");
      },
    });
    expect(failed).toBe("failed");
    expect(existsSync(path.join(appData, "Secondfire"))).toBe(false);
    expect(readdirSync(appData)).toEqual(["Koala Team"]);

    expect(migrateLegacyUserData(appData)).toBe("migrated");
    expect(readFileSync(path.join(appData, "Secondfire", "Cookies"), "utf8")).toBe("cookies-data");
  });

  it("defers migration while the legacy app's SingletonLock points to a live process and retries even if setup.json exists", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    writeFileSync(path.join(legacy, "Cookies"), "legacy-session");
    symlinkSync("MacBook.local-42424", path.join(legacy, "SingletonLock"));

    expect(migrateLegacyUserData(appData, { isProcessAlive: (pid) => pid === 42424 })).toBe(
      "deferred-running",
    );
    const target = path.join(appData, "Secondfire");
    expect(existsSync(path.join(target, ".profile-migration-pending"))).toBe(true);
    // Even if a setup.json somehow appeared before the retry, the pending marker ensures migration still runs.
    writeFileSync(path.join(target, "setup.json"), '{"serverUrl":"https://empty.example"}');

    expect(migrateLegacyUserData(appData, { isProcessAlive: () => false })).toBe("migrated");
    expect(readFileSync(path.join(target, "Cookies"), "utf8")).toBe("legacy-session");
    expect(existsSync(path.join(target, ".profile-migrated"))).toBe(true);
    expect(existsSync(path.join(target, ".profile-migration-pending"))).toBe(false);
  });

  it("keeps a pre-existing non-empty Secondfire folder as backup instead of deleting it", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    const target = path.join(appData, "Secondfire");
    mkdirSync(legacy, { recursive: true });
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    writeFileSync(path.join(target, "custom-note.txt"), "keep-me");

    expect(migrateLegacyUserData(appData)).toBe("migrated");
    const backups = readdirSync(appData).filter((name) =>
      name.startsWith(".Secondfire.pre-migration-"),
    );
    expect(backups).toHaveLength(1);
    expect(readFileSync(path.join(appData, backups[0] ?? "", "custom-note.txt"), "utf8")).toBe(
      "keep-me",
    );
  });

  it("defers page-apps data migration while any nested page app SingletonLock is live", () => {
    const appData = makeTempDir();
    const legacyApp = path.join(appData, "Koala Team Apps", "app-1");
    mkdirSync(legacyApp, { recursive: true });
    writeFileSync(path.join(legacyApp, "token"), "tok-secret");
    symlinkSync("MacBook.local-51515", path.join(legacyApp, "SingletonLock"));

    expect(migrateLegacyPageAppsData(appData, { isProcessAlive: (pid) => pid === 51515 })).toBe(
      "deferred-running",
    );
    expect(existsSync(path.join(appData, "Secondfire Apps", ".profile-migration-pending"))).toBe(
      true,
    );

    expect(migrateLegacyPageAppsData(appData, { isProcessAlive: () => false })).toBe("migrated");
    expect(readFileSync(path.join(appData, "Secondfire Apps", "app-1", "token"), "utf8")).toBe(
      "tok-secret",
    );
  });

  it("ignores a stale SingletonLock whose PID was recycled by an unrelated process", () => {
    const appData = makeTempDir();
    const legacy = path.join(appData, "Koala Team");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    // Current Vitest node process is alive, but is not the legacy app binary.
    symlinkSync(`MacBook.local-${process.pid}`, path.join(legacy, "SingletonLock"));

    expect(migrateLegacyUserData(appData)).toBe("migrated");
    expect(existsSync(path.join(appData, "Secondfire", "setup.json"))).toBe(true);
  });

  it("allows continuing anyway via ignoreRunningLock and keeps page apps untouched while userData is deferred", () => {
    const root = makeTempDir();
    const appData = path.join(root, "Application Support");
    const home = path.join(root, "home");
    const legacy = path.join(appData, "Koala Team");
    const legacyAppsData = path.join(appData, "Koala Team Apps", "app-1");
    const legacyBundles = path.join(home, "Applications", "Koala Team Apps");
    mkdirSync(legacy, { recursive: true });
    mkdirSync(legacyAppsData, { recursive: true });
    mkdirSync(path.join(legacyBundles, "Sales.app"), { recursive: true });
    writeFileSync(path.join(legacy, "setup.json"), '{"serverUrl":"https://secondfire.app"}');
    writeFileSync(
      path.join(legacy, "page-apps.json"),
      JSON.stringify({
        apps: [
          {
            appId: "app-1",
            pageId: "page-1",
            title: "Sales",
            server: "https://secondfire.app",
            bundlePath: path.join(legacyBundles, "Sales.app"),
          },
        ],
      }),
    );
    writeFileSync(path.join(legacyAppsData, "token"), "tok-secret");
    symlinkSync("MacBook.local-42424", path.join(legacy, "SingletonLock"));
    const { bridge } = memoryKeychain({
      "Koala Team Safe Storage::Koala Team Key": "secret-key",
    });

    const deferred = migrateLegacyMacProfile(appData, home, bridge, {
      isProcessAlive: (pid) => pid === 42424,
    });
    expect(deferred).toEqual({
      keychain: "migrated",
      userData: "deferred-running",
      pageAppsData: "deferred-running",
      pageAppsBundles: "deferred-running",
      preferences: "skipped",
    });
    // Page apps bundles and data stay untouched while the legacy app is open.
    expect(existsSync(legacyBundles)).toBe(true);
    expect(existsSync(path.join(home, "Applications", "Secondfire Apps"))).toBe(false);
    expect(existsSync(path.join(appData, "Secondfire Apps"))).toBe(false);

    // "Continue Anyway" (ignoreRunningLock) migrates everything together and rewrites page-apps.json.
    const forced = migrateLegacyMacProfile(appData, home, bridge, {
      isProcessAlive: (pid) => pid === 42424,
      ignoreRunningLock: true,
    });
    expect(forced).toEqual({
      keychain: "already-present",
      userData: "migrated",
      pageAppsData: "migrated",
      pageAppsBundles: "migrated",
      preferences: "skipped",
    });
    expect(existsSync(legacyBundles)).toBe(false);
    expect(existsSync(path.join(home, "Applications", "Secondfire Apps", "Sales.app"))).toBe(true);
    const registry = JSON.parse(
      readFileSync(path.join(appData, "Secondfire", "page-apps.json"), "utf8"),
    ) as { apps: Array<{ bundlePath: string }> };
    expect(registry.apps[0]?.bundlePath).toBe(
      path.join(home, "Applications", "Secondfire Apps", "Sales.app"),
    );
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

  it("migrates Koala Team Apps data, bundles, and registry bundlePath entries", () => {
    const root = makeTempDir();
    const appData = path.join(root, "Application Support");
    const home = path.join(root, "home");
    const legacyAppsData = path.join(appData, "Koala Team Apps", "app-1");
    const legacyBundles = path.join(home, "Applications", "Koala Team Apps");
    const targetUserData = path.join(appData, "Secondfire");
    mkdirSync(legacyAppsData, { recursive: true });
    mkdirSync(path.join(legacyBundles, "Sales.app"), { recursive: true });
    mkdirSync(targetUserData, { recursive: true });
    writeFileSync(path.join(legacyAppsData, "token"), "tok-secret");
    writeFileSync(
      path.join(targetUserData, "page-apps.json"),
      JSON.stringify({
        apps: [
          {
            appId: "app-1",
            pageId: "page-1",
            title: "Sales",
            server: "https://secondfire.app",
            bundlePath: path.join(legacyBundles, "Sales.app"),
          },
        ],
      }),
    );

    expect(migrateLegacyPageAppsData(appData)).toBe("migrated");
    expect(readFileSync(path.join(appData, "Secondfire Apps", "app-1", "token"), "utf8")).toBe(
      "tok-secret",
    );

    const target = path.join(home, "Applications", "Secondfire Apps");
    mkdirSync(target);
    expect(migrateLegacyPageAppsBundles(home, targetUserData)).toBe("skipped");
    expect(existsSync(path.join(legacyBundles, "Sales.app"))).toBe(true);
    expect(readdirSync(target)).toEqual([]);
    rmSync(target, { recursive: true });
    expect(migrateLegacyPageAppsBundles(home, targetUserData)).toBe("migrated");
    expect(existsSync(legacyBundles)).toBe(false);
    expect(existsSync(path.join(home, "Applications", "Secondfire Apps", "Sales.app"))).toBe(true);
    const registry = JSON.parse(
      readFileSync(path.join(targetUserData, "page-apps.json"), "utf8"),
    ) as { apps: Array<{ bundlePath: string }> };
    expect(registry.apps[0]?.bundlePath).toBe(
      path.join(home, "Applications", "Secondfire Apps", "Sales.app"),
    );
  });

  it("copies com.koalamanager.team.plist to app.secondfire.desktop.plist without deleting the source", () => {
    const home = makeTempDir();
    const prefs = path.join(home, "Library", "Preferences");
    mkdirSync(prefs, { recursive: true });
    const legacyPlist = path.join(prefs, "com.koalamanager.team.plist");
    const targetPlist = path.join(prefs, "app.secondfire.desktop.plist");
    writeFileSync(legacyPlist, "bplist00-legacy");

    expect(migrateLegacyMacPreferences(home)).toBe("migrated");
    expect(readFileSync(targetPlist, "utf8")).toBe("bplist00-legacy");
    expect(existsSync(legacyPlist)).toBe(true);

    // Second run skips and never overwrites the target plist.
    writeFileSync(targetPlist, "bplist00-updated");
    expect(migrateLegacyMacPreferences(home)).toBe("skipped");
    expect(readFileSync(targetPlist, "utf8")).toBe("bplist00-updated");
  });

  it("skips symlinked legacy preferences plists", () => {
    const home = makeTempDir();
    const prefs = path.join(home, "Library", "Preferences");
    mkdirSync(prefs, { recursive: true });
    const outside = path.join(home, "outside.plist");
    writeFileSync(outside, "outside");
    symlinkSync(outside, path.join(prefs, "com.koalamanager.team.plist"));

    expect(migrateLegacyMacPreferences(home)).toBe("skipped");
    expect(existsSync(path.join(prefs, "app.secondfire.desktop.plist"))).toBe(false);
  });
});
