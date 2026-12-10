const { createRequire } = require("node:module");

const expoRequire = createRequire(require.resolve("expo/package.json"));
const expo = expoRequire("@expo/metro-config/babel-transformer");

exports.transform = async (params) => {
  const { compileKoalaCatalog } = await import("@rakazo/i18n/koala-compile-catalog");
  const { source } = await compileKoalaCatalog(params.filename, {
    strict: process.env.NODE_ENV !== "production",
  });
  return expo.transform({ ...params, src: source });
};
