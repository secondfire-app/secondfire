// SECONDFIRE: distribution
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { resolveTypeScriptSource } = require("./metro-resolver");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getSentryExpoConfig(projectRoot);
config.cacheVersion += require("./secondfire-catalog-cache.cjs"); // SECONDFIRE: translations
// SECONDFIRE: distribution
if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1") {
  // Older build profiles must select the same return URLs as current ones.
  process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
  config.cacheVersion += "-secondfire-brand";
  const serialize = config.serializer.customSerializer;
  const scanner = path.resolve(projectRoot, "../secondfire/check-mobile-package.py");
  config.serializer.customSerializer = async (...args) => {
    const result = await serialize(...args);
    if (args[3].dev) return result;
    const bundles = result.artifacts
      ? result.artifacts
          .filter((artifact) => artifact.type === "js")
          .map((artifact) => artifact.source)
      : [typeof result === "string" ? result : result.code];
    if (bundles.length === 0) throw new Error("Missing Secondfire JavaScript bundle");
    for (const bundle of bundles) {
      const check = spawnSync("python3", [scanner, "-"], { input: bundle, encoding: "utf8" });
      if (check.error) throw check.error;
      if (check.status !== 0)
        throw new Error(check.stderr || check.stdout || "Secondfire bundle scan failed");
    }
    return result;
  };
}
// Translation catalogs are `.po` files that Lingui compiles as they load; every other file goes
// through Sentry's transformer as before.
process.env.RAKAZO_UPSTREAM_BABEL_TRANSFORMER = config.transformer.babelTransformerPath;
// SECONDFIRE: distribution
config.transformer.babelTransformerPath =
  (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
    ? require.resolve("../secondfire/mobile-brand-transformer.cjs")
    : require.resolve("./metro-transformer");
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: false,
    inlineRequires: true,
  },
});
config.resolver.sourceExts = [...config.resolver.sourceExts, "po"];

// Keep Metro's file watcher and haste map out of non-mobile monorepo folders so edits or builds
// in sibling apps do not slow startup or trigger spurious reloads.
const escapedRoot = workspaceRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ignoredWorkspaceDirs = [
  "apps/(?:api|chrome|cli|desktop|exact|web|worker|www)",
  "packages/(?:adapter-kit|adapters|auth|db|memory|page-kit|testkit)",
  "(?:infra|docs|examples)",
];
const nonMobileBlockList = new RegExp(
  `^${escapedRoot}[\\\\/](?:${ignoredWorkspaceDirs.join("|")})(?:[\\\\/].*)?$`,
);
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = Array.isArray(existingBlockList)
  ? [...existingBlockList, nonMobileBlockList]
  : existingBlockList
    ? [existingBlockList, nonMobileBlockList]
    : [nonMobileBlockList];

const defaultResolveRequest = config.resolver.resolveRequest;
const pinned = new Set(["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-native"]);
const resolvedFromApp = new Map();

function resolveFromApp(moduleName) {
  if (resolvedFromApp.has(moduleName)) return resolvedFromApp.get(moduleName);
  try {
    const filePath = require.resolve(moduleName, { paths: [projectRoot] });
    resolvedFromApp.set(moduleName, filePath);
    return filePath;
  } catch {
    resolvedFromApp.set(moduleName, null);
    return null;
  }
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // SECONDFIRE: brand
  if (
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1" &&
    moduleName.startsWith("../../assets/")
  )
    moduleName = require("./plugins/secondfire-native-brand").artwork(moduleName);
  if (pinned.has(moduleName) || moduleName.startsWith("react-native/")) {
    const filePath = resolveFromApp(moduleName);
    if (filePath) return { type: "sourceFile", filePath };
  }
  if (defaultResolveRequest) {
    return resolveTypeScriptSource(context, moduleName, platform, defaultResolveRequest);
  }
  return resolveTypeScriptSource(context, moduleName, platform, context.resolveRequest);
};

module.exports = config;
