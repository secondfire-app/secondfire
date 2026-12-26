/**
 * Secondfire iOS native fingerprint configuration for @expo/fingerprint / expo-updates.
 *
 * Ensures the iOS runtimeVersion fingerprint changes only when iOS native code,
 * iOS config plugins, iOS native modules, or iOS app configuration actually change —
 * ignoring Android-only plugins/fields and source code comments.
 */

const ANDROID_ONLY_PLUGINS = new Set([
  "./plugins/with-android-no-gwp-asan",
  "./plugins/with-android-gradle-perf",
  "./plugins/with-lan-cleartext",
]);

const COMMENT_STRIPPABLE_EXT = /\.(?:[cm]?[jt]sx?|swift|mm?|c|h|cc|cpp|hpp)$/i;
const COMMENT_OR_LITERAL =
  /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

function stripCodeComments(source) {
  const withoutComments = source.replace(COMMENT_OR_LITERAL, (token) => {
    if (token.startsWith("/*")) return token.includes("\n") ? "\n" : " ";
    if (token.startsWith("//")) return "";
    return token;
  });
  return withoutComments
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .join("\n");
}

function normalizeExpoConfigForIos(rawJson) {
  let config;
  try {
    config = JSON.parse(rawJson);
  } catch {
    return rawJson;
  }
  if (!config || typeof config !== "object") return rawJson;
  const next = { ...config };
  delete next.android;
  delete next.web;
  if (next.extra && typeof next.extra === "object") {
    const { secondfireVersion: _shownOnly, ...extra } = next.extra;
    next.extra = extra;
  }
  if (Array.isArray(next.plugins)) {
    next.plugins = next.plugins
      .filter((entry) => {
        const name = Array.isArray(entry) ? entry[0] : entry;
        return !ANDROID_ONLY_PLUGINS.has(name);
      })
      .map((entry) => {
        if (
          Array.isArray(entry) &&
          entry[0] === "expo-sharing" &&
          entry[1] &&
          typeof entry[1] === "object"
        ) {
          const { android: _android, ...rest } = entry[1];
          return [entry[0], rest];
        }
        return entry;
      });
  }
  return JSON.stringify(next);
}

function createIosFileHookTransform() {
  const fileBuffers = new WeakMap();
  return function fileHookTransform(source, chunk, isEndOfFile, encoding) {
    if (source.type === "contents" && source.id === "expoConfig") {
      if (chunk == null) return null;
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      return normalizeExpoConfigForIos(text);
    }
    if (source.type === "file" && COMMENT_STRIPPABLE_EXT.test(source.filePath)) {
      let chunks = fileBuffers.get(source);
      if (!chunks) {
        chunks = [];
        fileBuffers.set(source, chunks);
      }
      if (chunk != null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding || "utf8"));
      }
      if (!isEndOfFile) return null;
      fileBuffers.delete(source);
      const fullText = Buffer.concat(chunks).toString("utf8");
      return stripCodeComments(fullText);
    }
    return chunk;
  };
}

const isAndroidTarget = process.argv.includes("android") || process.env.PLATFORM_NAME === "android";

const config = isAndroidTarget
  ? {}
  : {
      // app.config.ts is already ignored by @expo/fingerprint because its evaluated output is
      // hashed in `expoConfig`. Ignore its helper modules and Android-only config plugins too.
      ignorePaths: [
        "plugins/with-android-no-gwp-asan.js",
        "plugins/with-android-gradle-perf.js",
        "plugins/with-lan-cleartext.js",
        "secondfire-app-config.cjs",
        "../../packages/contracts/src/clients/network-host.ts",
      ],
      fileHookTransform: createIosFileHookTransform(),
    };

module.exports = {
  ...config,
  stripCodeComments,
  normalizeExpoConfigForIos,
  createIosFileHookTransform,
};
