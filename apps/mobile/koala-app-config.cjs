const { readFileSync } = require("node:fs");
const path = require("node:path");

const bundleId = "com.koalamanager.team";

function withKoalaMobileConfig(projectRoot, configure) {
  return (context) => {
    if (process.env.EXPO_PUBLIC_KOALA_PILOT !== "1") return configure(context);
    return applyKoalaMobileConfig(configure(context, bundleId), projectRoot);
  };
}

function applyKoalaMobileConfig(result, projectRoot) {
  const assets = "../../packages/koala-brand/assets/mobile";
  const locales = Object.fromEntries(
    Object.entries(result.locales ?? {}).map(([locale, source]) => {
      const catalog =
        typeof source === "string"
          ? JSON.parse(readFileSync(path.join(projectRoot, source), "utf8"))
          : source;
      const ios = koalaPermissionText(catalog.ios ?? {});
      if (locale === "it") {
        const calendar =
          "Consenti a Koala Team di leggere e aggiungere eventi nei calendari che scegli per i tuoi bot.";
        const reminders =
          "Consenti a Koala Team di creare e completare promemoria negli elenchi che scegli per i tuoi bot.";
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
  return {
    ...result,
    name: "Koala Team",
    scheme: undefined,
    icon: `${assets}/icon.png`,
    locales,
    ios: {
      ...result.ios,
      scheme: "koalateam",
      infoPlist: koalaPermissionText(result.ios?.infoPlist ?? {}),
    },
    android: {
      ...result.android,
      scheme: "koalateam",
      package: bundleId,
      blockedPermissions: [
        ...(result.android?.blockedPermissions ?? []),
        "android.permission.PACKAGE_USAGE_STATS",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE",
      ],
      adaptiveIcon: {
        ...result.android?.adaptiveIcon,
        foregroundImage: `${assets}/adaptive-icon.png`,
        monochromeImage: `${assets}/monochrome-icon.png`,
      },
    },
    plugins: result.plugins?.map((plugin) => {
      if (!Array.isArray(plugin) || plugin.length === 0) return plugin;
      const [name, options] = plugin;
      if (name === "expo-splash-screen")
        return [name, { ...options, image: `${assets}/splash-icon.png` }];
      if (name === "expo-notifications")
        return [name, { ...options, icon: `${assets}/notification-icon.png` }];
      return [name, koalaPermissionText(options ?? {})];
    }),
  };
}

function koalaPermissionText(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === "string" && /Permission$|UsageDescription$/.test(key)
        ? value.replaceAll("Rakazo", "Koala Team")
        : value,
    ]),
  );
}

module.exports = { withKoalaMobileConfig };
