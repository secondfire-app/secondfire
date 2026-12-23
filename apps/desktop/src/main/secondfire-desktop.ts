import path from "node:path";
import { app, dialog } from "electron";
import { t } from "./i18n.js";
import { migrateLegacyMacProfile } from "./secondfire-mac-profile-migration.js";

let legacyMigrationDeferred = false;

/** Package switches that turn off desktop services the Secondfire demo build does not ship. */
export const updatesOff = () => {
  const desktopUpdates =
    process.env.SECONDFIRE_DESKTOP_UPDATES || process.env.KOALA_DESKTOP_UPDATES;
  return desktopUpdates === "0" || (desktopUpdates === "1" && process.platform !== "darwin");
};
export const nativeStackOff = () => process.env.RAKAZO_DESKTOP_NO_NATIVE_STACK === "1";
export const localStackOff = () => process.env.RAKAZO_DESKTOP_NO_LOCAL_STACK === "1";

/** Without local images no address alias can be verified, so none is checked. */
export function aliasVerifier<T>(verify: T): T | undefined {
  return localStackOff() ? undefined : verify;
}

export function unavailableMessage(): string | undefined {
  return localStackOff()
    ? t("This computer is unavailable because no local images are configured.")
    : undefined;
}

// Honors Chromium's --user-data-dir (<home>/Library/Application Support/<name>) for isolated migration tests.
function migrationDirs() {
  const customUserData = app.commandLine.getSwitchValue("user-data-dir");
  if (!customUserData) {
    return { appData: app.getPath("appData"), homeDir: app.getPath("home") };
  }
  const appData = path.dirname(customUserData);
  return { appData, homeDir: path.dirname(path.dirname(appData)) };
}

/** Sets Secondfire's Electron identity (isolated in dev) and migrates legacy Mac data. */
export function configureIdentity() {
  if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) !== "1") return;
  const profileName = app.isPackaged ? "Secondfire" : "Secondfire Dev";
  if (app.getName() !== profileName) {
    app.setName(profileName);
  }
  if (!process.env.RAKAZO_PERFORMANCE_USER_DATA) {
    const { appData, homeDir } = migrationDirs();
    const targetUserData = path.join(appData, profileName);
    if (app.getPath("userData") !== targetUserData) {
      app.setPath("userData", targetUserData);
    }
    if (process.platform === "darwin" && app.isPackaged) {
      const result = migrateLegacyMacProfile(appData, homeDir);
      legacyMigrationDeferred =
        result.userData === "deferred-running" || result.pageAppsData === "deferred-running";
      console.info(
        `[secondfire] mac profile migration: keychain=${result.keychain} userData=${result.userData} pageAppsData=${result.pageAppsData} pageAppsBundles=${result.pageAppsBundles} preferences=${result.preferences}`,
      );
    }
  }
}

/** Blocks startup when the previous app is still open so Secondfire never opens an empty profile. */
export async function awaitLegacyAppClosed(): Promise<boolean> {
  if (!legacyMigrationDeferred) return false;
  const italian = app.getLocale().toLowerCase().startsWith("it");
  console.info("[secondfire] mac profile migration: deferred (waiting for previous app to close)");
  let attempts = 0;
  while (legacyMigrationDeferred) {
    const allowOverride = attempts > 0;
    const buttons = italian
      ? allowOverride
        ? ["Riprova", "Continua comunque", "Esci"]
        : ["Riprova", "Esci"]
      : allowOverride
        ? ["Try Again", "Continue Anyway", "Quit"]
        : ["Try Again", "Quit"];
    const cancelId = buttons.length - 1;
    const { response } = await dialog.showMessageBox({
      type: "warning",
      title: "Secondfire",
      message: italian
        ? "Chiudi la versione precedente di Secondfire per completare il passaggio."
        : "Close the previous version of Secondfire to complete the migration.",
      detail: italian
        ? "Esci dalla finestra precedente e premi Riprova, oppure esci e riapri Secondfire dopo averla chiusa."
        : "Quit the previous app window and click Try Again, or quit and reopen Secondfire after closing it.",
      buttons,
      defaultId: 0,
      cancelId,
    });
    if (response === cancelId) {
      app.exit(0);
      return true;
    }
    attempts += 1;
    const ignoreRunningLock = allowOverride && response === 1;
    const { appData, homeDir } = migrationDirs();
    const result = migrateLegacyMacProfile(appData, homeDir, undefined, { ignoreRunningLock });
    legacyMigrationDeferred =
      result.userData === "deferred-running" || result.pageAppsData === "deferred-running";
    console.info(
      `[secondfire] mac profile migration retry: keychain=${result.keychain} userData=${result.userData} pageAppsData=${result.pageAppsData} pageAppsBundles=${result.pageAppsBundles} preferences=${result.preferences}`,
    );
  }
  return false;
}

export function desktopDisplayName() {
  return (process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1"
    ? "Secondfire"
    : app.name;
}
export function configureAbout() {
  if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1")
    app.setAboutPanelOptions({
      applicationName: desktopDisplayName(),
      applicationVersion: app.getVersion(),
      version: "",
    });
}

export function developmentIcons() {
  return (process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1"
    ? path.resolve(app.getAppPath(), "../../packages/secondfire-brand/assets/desktop")
    : path.join(app.getAppPath(), "assets", "app-icons");
}
