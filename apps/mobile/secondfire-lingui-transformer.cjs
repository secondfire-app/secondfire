const { createRequire } = require("node:module");

const expoRequire = createRequire(require.resolve("expo/package.json"));
const expo = expoRequire("@expo/metro-config/babel-transformer");

exports.transform = async (params) => {
  const { compileSecondfireCatalog } = await import("@secondfire/i18n/secondfire-compile-catalog");
  const { source } = await compileSecondfireCatalog(params.filename, {
    strict: process.env.NODE_ENV !== "production",
  });
  return expo.transform({ ...params, src: source });
};
