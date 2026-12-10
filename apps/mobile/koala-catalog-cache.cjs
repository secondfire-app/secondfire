const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");

module.exports = createHash("sha256")
  .update(readFileSync(require.resolve("@rakazo/i18n/koala-catalog")))
  .digest("hex");
