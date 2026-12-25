import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";

// compat-shim(after v0.40.0): derive legacy names from the single allowed technical string so
// the package scanner continues to block any accidental "Koala Team" copy elsewhere.
const LEGACY_KEYCHAIN_SERVICE = "Koala Team Safe Storage";
export const LEGACY_APP_NAME = LEGACY_KEYCHAIN_SERVICE.replace(/ Safe Storage$/, "");
const LEGACY_KEYCHAIN_ACCOUNT = `${LEGACY_APP_NAME} Key`;
const LEGACY_PAGE_APPS_FOLDER = `${LEGACY_APP_NAME} Apps`;
// compat-shim(after v0.40.0): previous macOS bundle identifier before app.secondfire.desktop.
const LEGACY_BUNDLE_ID = "com.koalamanager.team";
const TARGET_BUNDLE_ID = "app.secondfire.desktop";
const TARGET_APP_NAME = "Secondfire";
const TARGET_KEYCHAIN_SERVICE = `${TARGET_APP_NAME} Safe Storage`;
const TARGET_KEYCHAIN_ACCOUNT = `${TARGET_APP_NAME} Key`;
const TARGET_PAGE_APPS_FOLDER = `${TARGET_APP_NAME} Apps`;
const MIGRATION_MARKER = ".profile-migrated";
const PENDING_MARKER = ".profile-migration-pending";

const SKIPPED_ENTRIES = new Set([
  "SingletonLock",
  "SingletonSocket",
  "SingletonCookie",
  "lockfile",
  "Cache",
  "Code Cache",
  "GPUCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "Crashpad",
]);

export interface MacKeychainBridge {
  hasGenericPassword(service: string, account: string): boolean;
  readGenericPassword(service: string, account: string): Uint8Array | null;
  addGenericPassword(service: string, account: string, password: Uint8Array): boolean;
}

export type KeychainMigrationResult = "already-present" | "migrated" | "missing" | "failed";
export type DirectoryMigrationResult = "migrated" | "skipped" | "deferred-running" | "failed";

export interface MacProfileMigrationResult {
  keychain: KeychainMigrationResult;
  userData: DirectoryMigrationResult;
  pageAppsData: DirectoryMigrationResult;
  pageAppsBundles: DirectoryMigrationResult;
  preferences: DirectoryMigrationResult;
}

export interface DirectoryCopyOptions {
  copyDir?: (source: string, destination: string) => void;
  isProcessAlive?: (pid: number) => boolean;
  ignoreRunningLock?: boolean;
}

interface KoffiModule {
  load(path: string): {
    func(signature: string): (...args: unknown[]) => number;
  };
  decode(pointer: unknown, type: string, length: number): Uint8Array;
}

export function createDarwinKeychainBridge(): MacKeychainBridge | null {
  try {
    const require = nodeModule.createRequire(import.meta.url);
    const koffi = require("koffi") as KoffiModule;
    const security = koffi.load("/System/Library/Frameworks/Security.framework/Security");
    const findGenericPassword = security.func(
      "int SecKeychainFindGenericPassword(void *keychainOrArray, uint32 serviceNameLength, const char *serviceName, uint32 accountNameLength, const char *accountName, _Out_ uint32 *passwordLength, _Out_ void **passwordData, void **itemRef)",
    );
    const freeContent = security.func("int SecKeychainItemFreeContent(void *attrList, void *data)");
    const addGenericPassword = security.func(
      "int SecKeychainAddGenericPassword(void *keychain, uint32 serviceNameLength, const char *serviceName, uint32 accountNameLength, const char *accountName, uint32 passwordLength, const void *passwordData, void **itemRef)",
    );

    return {
      hasGenericPassword(service, account) {
        const status = findGenericPassword(
          null,
          Buffer.byteLength(service),
          service,
          Buffer.byteLength(account),
          account,
          null,
          null,
          null,
        );
        return status === 0;
      },
      readGenericPassword(service, account) {
        const lengthOut = [0];
        const dataOut: unknown[] = [null];
        const status = findGenericPassword(
          null,
          Buffer.byteLength(service),
          service,
          Buffer.byteLength(account),
          account,
          lengthOut,
          dataOut,
          null,
        );
        const length = lengthOut[0] ?? 0;
        if (status !== 0 || !dataOut[0] || length <= 0) return null;
        try {
          return Uint8Array.from(koffi.decode(dataOut[0], "uint8", length));
        } finally {
          freeContent(null, dataOut[0]);
        }
      },
      addGenericPassword(service, account, password) {
        const status = addGenericPassword(
          null,
          Buffer.byteLength(service),
          service,
          Buffer.byteLength(account),
          account,
          password.byteLength,
          password,
          null,
        );
        return status === 0;
      },
    };
  } catch {
    return null;
  }
}

export function migrateLegacyKeychain(bridge: MacKeychainBridge | null): KeychainMigrationResult {
  if (!bridge) return "failed";
  try {
    if (bridge.hasGenericPassword(TARGET_KEYCHAIN_SERVICE, TARGET_KEYCHAIN_ACCOUNT)) {
      return "already-present";
    }
    if (!bridge.hasGenericPassword(LEGACY_KEYCHAIN_SERVICE, LEGACY_KEYCHAIN_ACCOUNT)) {
      return "missing";
    }
    const secret = bridge.readGenericPassword(LEGACY_KEYCHAIN_SERVICE, LEGACY_KEYCHAIN_ACCOUNT);
    if (!secret || secret.byteLength === 0) return "failed";
    try {
      return bridge.addGenericPassword(TARGET_KEYCHAIN_SERVICE, TARGET_KEYCHAIN_ACCOUNT, secret)
        ? "migrated"
        : "failed";
    } finally {
      secret.fill(0);
    }
  } catch {
    return "failed";
  }
}

function defaultIsLegacyProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  try {
    const command = execFileSync("/bin/ps", ["-p", String(pid), "-o", "command="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return command.includes(LEGACY_APP_NAME);
  } catch {
    return false;
  }
}

function hasLiveSingletonLock(
  dir: string,
  isProcessAlive: (pid: number) => boolean = defaultIsLegacyProcessRunning,
): boolean {
  const lock = path.join(dir, "SingletonLock");
  try {
    const target = readlinkSync(lock);
    const match = /-(\d+)$/.exec(target);
    if (!match) return false;
    const pid = Number(match[1]);
    return Number.isInteger(pid) && pid > 0 && isProcessAlive(pid);
  } catch {
    return false;
  }
}

function hasLiveNestedSingletonLock(
  dir: string,
  isProcessAlive: (pid: number) => boolean = defaultIsLegacyProcessRunning,
): boolean {
  if (hasLiveSingletonLock(dir, isProcessAlive)) return true;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && hasLiveSingletonLock(path.join(dir, entry.name), isProcessAlive)) {
        return true;
      }
    }
  } catch {
    // Ignore unreadable entries.
  }
  return false;
}

function defaultCopyDir(source: string, destination: string) {
  cpSync(source, destination, {
    recursive: true,
    force: false,
    errorOnExist: false,
    filter: (entry) => {
      if (entry === source) return true;
      const name = path.basename(entry);
      if (SKIPPED_ENTRIES.has(name)) return false;
      try {
        const stat = lstatSync(entry);
        return stat.isFile() || stat.isDirectory() || stat.isSymbolicLink();
      } catch {
        return false;
      }
    },
  });
}

function cleanupStaleStaging(parentDir: string, prefix: string) {
  try {
    for (const entry of readdirSync(parentDir)) {
      if (entry.startsWith(prefix)) {
        rmSync(path.join(parentDir, entry), { recursive: true, force: true });
      }
    }
  } catch {
    // Best-effort cleanup of abandoned staging directories.
  }
}

function writePendingMarker(targetDir: string) {
  try {
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(path.join(targetDir, PENDING_MARKER), "1\n", "utf8");
  } catch {
    // Best-effort pending marker.
  }
}

/** Drops the marks that make the next launch copy the previous profile over the current one. */
export function forgetPendingMigration(appDataDir: string) {
  for (const name of [TARGET_APP_NAME, TARGET_PAGE_APPS_FOLDER]) {
    const targetDir = path.join(appDataDir, name);
    rmSync(path.join(targetDir, PENDING_MARKER), { force: true });
    try {
      // An empty folder would read as one already in use, and stop a later copy.
      rmdirSync(targetDir);
    } catch {
      // It is missing or holds something.
    }
  }
}

function atomicCopyDirectory(
  parentDir: string,
  legacyName: string,
  targetName: string,
  alreadyPopulated: (targetDir: string) => boolean,
  isRunning: (legacyDir: string) => boolean,
  options: DirectoryCopyOptions = {},
): DirectoryMigrationResult {
  const legacyDir = path.join(parentDir, legacyName);
  const targetDir = path.join(parentDir, targetName);
  const marker = path.join(targetDir, MIGRATION_MARKER);
  const pending = existsSync(path.join(targetDir, PENDING_MARKER));
  if (!existsSync(legacyDir) || existsSync(marker)) {
    return "skipped";
  }
  if (!pending && alreadyPopulated(targetDir)) {
    return "skipped";
  }
  if (!options.ignoreRunningLock && isRunning(legacyDir)) {
    writePendingMarker(targetDir);
    return "deferred-running";
  }

  const stagingPrefix = `.${targetName}.migrating-`;
  cleanupStaleStaging(parentDir, stagingPrefix);
  const stagingDir = path.join(parentDir, `${stagingPrefix}${process.pid}-${Date.now()}`);
  const copyDir = options.copyDir ?? defaultCopyDir;
  let backupDir: string | null = null;
  let backupOnlyPending = false;
  try {
    mkdirSync(stagingDir, { recursive: true });
    copyDir(legacyDir, stagingDir);
    writeFileSync(path.join(stagingDir, MIGRATION_MARKER), "1\n", "utf8");

    if (existsSync(targetDir)) {
      const existing = readdirSync(targetDir);
      if (existing.length === 0) {
        rmdirSync(targetDir);
      } else {
        backupOnlyPending = existing.length === 1 && existing[0] === PENDING_MARKER;
        backupDir = path.join(
          parentDir,
          `.${targetName}.pre-migration-${process.pid}-${Date.now()}`,
        );
        renameSync(targetDir, backupDir);
      }
    }

    try {
      renameSync(stagingDir, targetDir);
    } catch (error) {
      if (backupDir && existsSync(backupDir) && !existsSync(targetDir)) {
        renameSync(backupDir, targetDir);
      }
      throw error;
    }

    // Only drop the displaced folder when it contained nothing but our own pending marker.
    if (backupDir && backupOnlyPending) {
      rmSync(backupDir, { recursive: true, force: true });
    }
    return "migrated";
  } catch {
    rmSync(stagingDir, { recursive: true, force: true });
    return "failed";
  }
}

export function migrateLegacyUserData(
  appDataDir: string,
  options: DirectoryCopyOptions = {},
): DirectoryMigrationResult {
  return atomicCopyDirectory(
    appDataDir,
    LEGACY_APP_NAME,
    TARGET_APP_NAME,
    (targetDir) => existsSync(path.join(targetDir, "setup.json")),
    (legacyDir) => hasLiveSingletonLock(legacyDir, options.isProcessAlive),
    options,
  );
}

export function migrateLegacyPageAppsData(
  appDataDir: string,
  options: DirectoryCopyOptions = {},
): DirectoryMigrationResult {
  if (!existsSync(path.join(appDataDir, LEGACY_PAGE_APPS_FOLDER))) return "skipped";
  const target = path.join(appDataDir, TARGET_PAGE_APPS_FOLDER);
  const existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || readdirSync(target).join() !== PENDING_MARKER))
    return "skipped";
  return atomicCopyDirectory(
    appDataDir,
    LEGACY_PAGE_APPS_FOLDER,
    TARGET_PAGE_APPS_FOLDER,
    (targetDir) =>
      existsSync(targetDir) && readdirSync(targetDir).some((entry) => entry !== PENDING_MARKER),
    (legacyDir) => hasLiveNestedSingletonLock(legacyDir, options.isProcessAlive),
    options,
  );
}

function rewritePageAppsRegistryPaths(
  userDataDir: string,
  legacyFolder: string,
  targetFolder: string,
) {
  const file = path.join(userDataDir, "page-apps.json");
  if (!existsSync(file)) return;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      apps?: Array<{ bundlePath?: unknown } & Record<string, unknown>>;
    };
    if (!Array.isArray(parsed.apps)) return;
    const prefix = `${legacyFolder}${path.sep}`;
    let changed = false;
    const apps = parsed.apps.map((entry) => {
      if (typeof entry.bundlePath === "string" && entry.bundlePath.startsWith(prefix)) {
        changed = true;
        return {
          ...entry,
          bundlePath: path.join(targetFolder, entry.bundlePath.slice(prefix.length)),
        };
      }
      return entry;
    });
    if (!changed) return;
    const next = `${file}.${process.pid}.tmp`;
    writeFileSync(next, `${JSON.stringify({ ...parsed, apps }, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    renameSync(next, file);
  } catch {
    // Registry recovery rebuilds from installed bundles on startup if unreadable.
  }
}

export function migrateLegacyPageAppsBundles(
  homeDir: string,
  userDataDir: string,
): DirectoryMigrationResult {
  const applicationsDir = path.join(homeDir, "Applications");
  const legacyFolder = path.join(applicationsDir, LEGACY_PAGE_APPS_FOLDER);
  const targetFolder = path.join(applicationsDir, TARGET_PAGE_APPS_FOLDER);
  if (!existsSync(legacyFolder)) return "skipped";
  try {
    if (
      lstatSync(targetFolder, { throwIfNoEntry: false }) ||
      !lstatSync(legacyFolder).isDirectory()
    )
      return "skipped";
    renameSync(legacyFolder, targetFolder);
    rewritePageAppsRegistryPaths(userDataDir, legacyFolder, targetFolder);
    return "migrated";
  } catch {
    return "failed";
  }
}

export function migrateLegacyMacPreferences(homeDir: string): DirectoryMigrationResult {
  const prefsDir = path.join(homeDir, "Library", "Preferences");
  const legacyPlist = path.join(prefsDir, `${LEGACY_BUNDLE_ID}.plist`);
  const targetPlist = path.join(prefsDir, `${TARGET_BUNDLE_ID}.plist`);
  try {
    const legacyStat = lstatSync(legacyPlist, { throwIfNoEntry: false });
    if (!legacyStat?.isFile()) return "skipped";
    if (lstatSync(targetPlist, { throwIfNoEntry: false })) return "skipped";
    const temp = path.join(prefsDir, `.${TARGET_BUNDLE_ID}.plist.${process.pid}.tmp`);
    try {
      writeFileSync(temp, readFileSync(legacyPlist), { mode: 0o600 });
      renameSync(temp, targetPlist);
      return "migrated";
    } catch {
      rmSync(temp, { force: true });
      return "failed";
    }
  } catch {
    return "failed";
  }
}

export function migrateLegacyMacProfile(
  appDataDir: string,
  homeDir: string,
  bridge: MacKeychainBridge | null = createDarwinKeychainBridge(),
  options: DirectoryCopyOptions = {},
): MacProfileMigrationResult {
  const targetUserData = path.join(appDataDir, TARGET_APP_NAME);
  const keychain = migrateLegacyKeychain(bridge);
  const preferences = migrateLegacyMacPreferences(homeDir);
  const userData = migrateLegacyUserData(appDataDir, options);
  if (userData === "deferred-running") {
    return {
      keychain,
      userData,
      pageAppsData: "deferred-running",
      pageAppsBundles: "deferred-running",
      preferences,
    };
  }
  const pageAppsData = migrateLegacyPageAppsData(appDataDir, options);
  if (pageAppsData === "deferred-running") {
    return {
      keychain,
      userData,
      pageAppsData,
      pageAppsBundles: "deferred-running",
      preferences,
    };
  }
  const pageAppsBundles = migrateLegacyPageAppsBundles(homeDir, targetUserData);
  return { keychain, userData, pageAppsData, pageAppsBundles, preferences };
}
