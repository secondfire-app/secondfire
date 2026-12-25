import path from "node:path";
import { app, dialog } from "electron";
import { startDesktopLocale, t } from "./i18n.js";
import type { MacProfileMigrationResult } from "./secondfire-mac-profile-migration.js";
import {
  forgetPendingMigration,
  migrateLegacyMacProfile,
} from "./secondfire-mac-profile-migration.js";
import type { ProfileAnswer, ProfileProblem } from "./secondfire-mac-profile-problem.js";
import { profileProblem, settleProfileProblem } from "./secondfire-mac-profile-problem.js";

let legacyProfileProblem: ProfileProblem | undefined;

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
      legacyProfileProblem = profileProblem(result);
      logMigration("migration", result);
    }
  }
}

function logMigration(step: string, result: MacProfileMigrationResult) {
  console.info(
    `[secondfire] mac profile ${step}: keychain=${result.keychain} userData=${result.userData} pageAppsData=${result.pageAppsData} pageAppsBundles=${result.pageAppsBundles} preferences=${result.preferences}`,
  );
}

async function askAboutProfile(
  problem: ProfileProblem,
  canContinue: boolean,
): Promise<ProfileAnswer> {
  const answers: ProfileAnswer[] = canContinue ? ["retry", "continue", "quit"] : ["retry", "quit"];
  const labels = { retry: t("Try Again"), continue: t("Continue Anyway"), quit: t("Quit") };
  const { response } = await dialog.showMessageBox({
    type: "warning",
    title: "Secondfire",
    message:
      problem === "running"
        ? t("Close the previous version of Secondfire to complete the migration.")
        : t("Secondfire could not copy your profile from the previous version."),
    detail:
      problem === "running"
        ? t(
            "Quit the previous app window and click Try Again, or quit and reopen Secondfire after closing it.",
          )
        : t(
            "Nothing was deleted: your data is still where it was. Check that the disk has free space, then click Try Again. If you continue, you will have to sign in again and redo this Mac’s settings.",
          ),
    buttons: answers.map((answer) => labels[answer]),
    defaultId: 0,
    cancelId: answers.length - 1,
  });
  return answers[response] ?? "quit";
}

/**
 * Before the first window: says why the previous app's profile is missing, so Secondfire never
 * opens an empty profile without a word. True when the person chose to quit.
 */
export async function awaitLegacyAppClosed(): Promise<boolean> {
  if (!legacyProfileProblem) return false;
  // The saved language is in the profile that is missing.
  startDesktopLocale(null, app.getPreferredSystemLanguages()[0] ?? app.getLocale());
  console.info(
    `[secondfire] mac profile migration: waiting for an answer (${legacyProfileProblem})`,
  );
  const { appData, homeDir } = migrationDirs();
  const ready = await settleProfileProblem(legacyProfileProblem, {
    ask: askAboutProfile,
    migrate: (options) => {
      const result = migrateLegacyMacProfile(appData, homeDir, undefined, options);
      logMigration("migration retry", result);
      return result;
    },
    startAfresh: () => forgetPendingMigration(appData),
  });
  if (!ready) app.exit(0);
  return !ready;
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
