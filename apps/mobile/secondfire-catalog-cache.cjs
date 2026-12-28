const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");

module.exports = createHash("sha256")
  .update(readFileSync(require.resolve("@secondfire/i18n/secondfire-catalog")))
  .update(readFileSync(require.resolve("../secondfire/mobile-brand-transformer.cjs")))
  .digest("hex");
