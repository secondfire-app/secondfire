const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const bundleId = "app.secondfire.mobile";
// compat-shim(after v0.40.0): keep accepting koalateam:// alongside secondfire:// for existing links and pairing.
const mobileSchemes = ["secondfire", "koalateam"];
const UPDATE_CHANNEL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DISALLOWED_UPDATE_HOSTS = new Set(["u.expo.dev", "rakazo.com"]);
const APP_ONLY_OMITTED_PLUGINS = new Set([
  "./plugins/with-share-extension",
  "./plugins/with-agent-notifications",
  "./plugins/with-app-intents",
  "./plugins/with-apple-watch",
  "expo-apple-authentication",
]);

function withSecondfireMobileConfig(projectRoot, configure) {
  return (context) => {
    if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
      return configure(context);
    return applySecondfireMobileConfig(configure(context, bundleId), projectRoot);
  };
}

function resolveSecondfireUpdates(existingUpdates, projectRoot) {
  const rawUrl = process.env.RAKAZO_UPDATES_URL?.trim();
  if (!rawUrl) return { enabled: false };

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("RAKAZO_UPDATES_URL must be a valid https:// URL.");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (parsed.protocol !== "https:" || !host || !/^https:\/\/[^/\\]/i.test(rawUrl)) {
    throw new Error("RAKAZO_UPDATES_URL must use https://.");
  }
  if (
    DISALLOWED_UPDATE_HOSTS.has(host) ||
    [...DISALLOWED_UPDATE_HOSTS].some((blocked) => host.endsWith(`.${blocked}`))
  ) {
    throw new Error(`RAKAZO_UPDATES_URL must not target ${host}.`);
  }

  const channel = process.env.RAKAZO_UPDATES_CHANNEL?.trim() || "pilot";
  if (!UPDATE_CHANNEL.test(channel)) {
    throw new Error(
      "RAKAZO_UPDATES_CHANNEL must contain only lowercase letters, digits, and hyphens.",
    );
  }

  const certificateRelative = "./certs/certificate.pem";
  const certificatePath = path.join(projectRoot, "certs", "certificate.pem");
  if (!existsSync(certificatePath)) {
    throw new Error(`Missing code-signing certificate at ${certificatePath}.`);
  }

  return {
    ...existingUpdates,
    enabled: true,
    url: rawUrl,
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0,
    codeSigningCertificate: certificateRelative,
    codeSigningMetadata: {
      keyid: "main",
      alg: "rsa-v1_5-sha256",
    },
    requestHeaders: {
      ...(existingUpdates?.requestHeaders ?? {}),
      "expo-channel-name": channel,
    },
  };
}

/** App Store Connect refuses a build number it has already seen for the same version. */
function testFlightBuildNumber() {
  const value = process.env.SECONDFIRE_IOS_BUILD_NUMBER?.trim() ?? "";
  if (!/^[1-9]\d{0,8}(\.\d{1,4}){0,2}$/.test(value)) {
    throw new Error("SECONDFIRE_IOS_BUILD_NUMBER must be one to three numbers, such as 12.1.");
  }
  return value;
}

/** The Mac app's version is the release number of the whole product. */
function releaseVersion(projectRoot) {
  return JSON.parse(readFileSync(path.join(projectRoot, "../desktop/package.json"), "utf8"))
    .version;
}

function applySecondfireMobileConfig(result, projectRoot) {
  const assets = "../../packages/secondfire-brand/assets/mobile";
  const locales = Object.fromEntries(
    Object.entries(result.locales ?? {}).map(([locale, source]) => {
      const catalog =
        typeof source === "string"
          ? JSON.parse(readFileSync(path.join(projectRoot, source), "utf8"))
          : source;
      const ios = secondfirePermissionText(catalog.ios ?? {});
      if (locale === "it") {
        const calendar =
          "Consenti a Secondfire di leggere e aggiungere eventi nei calendari che scegli per i tuoi bot.";
        const reminders =
          "Consenti a Secondfire di creare e completare promemoria negli elenchi che scegli per i tuoi bot.";
        Object.assign(ios, {
          NSCalendarsUsageDescription: calendar,
          NSCalendarsFullAccessUsageDescription: calendar,
          NSRemindersUsageDescription: reminders,
          NSRemindersFullAccessUsageDescription: reminders,
        });
      }
      return [locale, { ...catalog, ios }];
    }),
  );
  const updates = resolveSecondfireUpdates(result.updates, projectRoot);
  const otaEnabled = Boolean(process.env.RAKAZO_UPDATES_URL?.trim());
  const personalTeam = process.env.SECONDFIRE_IOS_PERSONAL_TEAM === "1";
  const testFlight = process.env.SECONDFIRE_IOS_TESTFLIGHT === "1";
  if (personalTeam && testFlight) {
    throw new Error("Set SECONDFIRE_IOS_PERSONAL_TEAM or SECONDFIRE_IOS_TESTFLIGHT, not both.");
  }
  // One signed target. Every extension would need its own identifier and profile.
  const appOnly = personalTeam || testFlight;
  const iosBase = {
    ...result.ios,
    icon: { light: `${assets}/icon.png`, dark: `${assets}/icon-dark.png` },
    scheme: mobileSchemes,
    infoPlist: secondfirePermissionText(result.ios?.infoPlist ?? {}),
  };
  if (appOnly) {
    delete iosBase.entitlements;
    delete iosBase.icon;
    delete iosBase.associatedDomains;
    iosBase.infoPlist = {
      ...iosBase.infoPlist,
      UIBackgroundModes: ["audio"],
    };
  }
  if (testFlight) {
    iosBase.buildNumber = testFlightBuildNumber();
    // The account holder answers the encryption questions in App Store Connect.
    const { usesNonExemptEncryption: _answer, ...iosConfig } = iosBase.config ?? {};
    iosBase.config = iosConfig;
  }
  return {
    ...result,
    name: "Secondfire",
    scheme: undefined,
    icon: `${assets}/icon.png`,
    web: { ...result.web, favicon: `${assets}/app-mark.png` },
    locales,
    // Shown under Settings. fingerprint.config.cjs leaves it out, so a release alone never
    // changes the native fingerprint.
    extra: { ...result.extra, secondfireVersion: releaseVersion(projectRoot) },
    ...(otaEnabled ? { runtimeVersion: { policy: "fingerprint" } } : {}),
    ...(updates !== undefined ? { updates } : {}),
    ios: iosBase,
    android: {
      ...result.android,
      icon: `${assets}/icon.png`,
      scheme: mobileSchemes,
      package: bundleId,
      blockedPermissions: [
        ...(result.android?.blockedPermissions ?? []),
        "android.permission.PACKAGE_USAGE_STATS",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE",
      ],
      adaptiveIcon: {
        backgroundColor: "#4F5BD5",
        foregroundImage: `${assets}/adaptive-icon.png`,
        monochromeImage: `${assets}/monochrome-icon.png`,
      },
    },
    plugins: result.plugins
      ?.filter((plugin) => {
        const name = Array.isArray(plugin) ? plugin[0] : plugin;
        if (name === "./plugins/with-alternate-app-icons") return false;
        if (appOnly && APP_ONLY_OMITTED_PLUGINS.has(name)) return false;
        return true;
      })
      .map((plugin) => {
        if (!Array.isArray(plugin) || plugin.length === 0) return plugin;
        const [name, options] = plugin;
        if (name === "expo-splash-screen")
          return [
            name,
            {
              ...options,
              backgroundColor: "#FFFFFF",
              dark: { backgroundColor: "#18191C", image: `${assets}/app-mark-dark.png` },
              image: `${assets}/app-mark.png`,
              imageWidth: 64,
            },
          ];
        if (name === "expo-notifications")
          return [
            name,
            {
              ...options,
              icon: `${assets}/notification-icon.png`,
              ...(personalTeam ? { enableRemoteNotifications: false } : {}),
              ...(testFlight ? { mode: "production" } : {}),
            },
          ];
        if (appOnly && name === "expo-sharing")
          return [name, { ...options, ios: { ...options?.ios, enabled: false } }];
        return [name, secondfirePermissionText(options ?? {})];
      }),
  };
}

function secondfirePermissionText(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === "string" && /Permission$|UsageDescription$/.test(key)
        ? value.replaceAll("Rakazo", "Secondfire")
        : value,
    ]),
  );
}

module.exports = { withSecondfireMobileConfig };
