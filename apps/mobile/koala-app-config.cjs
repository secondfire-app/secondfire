const { readFileSync } = require("node:fs");
const path = require("node:path");

const bundleId = "com.koalamanager.team";

function withKoalaMobileConfig(projectRoot, configure) {
  return (context) => {
    if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
      return configure(context);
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
  return {
    ...result,
    name: "Secondfire",
    scheme: undefined,
    icon: `${assets}/icon.png`,
    web: { ...result.web, favicon: `${assets}/app-mark.png` },
    locales,
    ios: {
      ...result.ios,
      icon: { light: `${assets}/icon.png`, dark: `${assets}/icon-dark.png` },
      scheme: "koalateam",
      infoPlist: koalaPermissionText(result.ios?.infoPlist ?? {}),
    },
    android: {
      ...result.android,
      icon: `${assets}/icon.png`,
      scheme: "koalateam",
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
      ?.filter((plugin) => plugin !== "./plugins/with-alternate-app-icons")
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
        ? value.replaceAll("Rakazo", "Secondfire")
        : value,
    ]),
  );
}

module.exports = { withKoalaMobileConfig };
