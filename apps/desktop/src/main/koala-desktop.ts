import path from "node:path";
import { app } from "electron";
import { t } from "./i18n.js";
import { migrateLegacyMacProfile } from "./koala-mac-profile-migration.js";

/** Package switches that turn off desktop services the Koala demo build does not ship. */
export const updatesOff = () =>
  process.env.KOALA_DESKTOP_UPDATES === "0" ||
  (process.env.KOALA_DESKTOP_UPDATES === "1" && process.platform !== "darwin");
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

/** Sets Secondfire's Electron identity (isolated in dev) and migrates legacy Mac data. */
export function configureIdentity() {
  if (process.env.KOALA_PILOT !== "1") return;
  const profileName = app.isPackaged ? "Secondfire" : "Secondfire Dev";
  if (app.getName() !== profileName) {
    app.setName(profileName);
  }
  if (!process.env.RAKAZO_PERFORMANCE_USER_DATA) {
    const appData = app.getPath("appData");
    const targetUserData = path.join(appData, profileName);
    if (app.getPath("userData") !== targetUserData) {
      app.setPath("userData", targetUserData);
    }
    if (process.platform === "darwin" && app.isPackaged) {
      const result = migrateLegacyMacProfile(appData, app.getPath("home"));
      console.info(
        `[secondfire] mac profile migration: keychain=${result.keychain} userData=${result.userData} pageAppsData=${result.pageAppsData} pageAppsBundles=${result.pageAppsBundles}`,
      );
    }
  }
}

export function desktopDisplayName() {
  return process.env.KOALA_PILOT === "1" ? "Secondfire" : app.name;
}
export function configureAbout() {
  if (process.env.KOALA_PILOT === "1")
    app.setAboutPanelOptions({
      applicationName: desktopDisplayName(),
      applicationVersion: app.getVersion(),
      version: "",
    });
}

export function developmentIcons() {
  return process.env.KOALA_PILOT === "1"
    ? path.resolve(app.getAppPath(), "../../packages/koala-brand/assets/desktop")
    : path.join(app.getAppPath(), "assets", "app-icons");
}
