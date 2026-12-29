const { execFileSync } = require("node:child_process");
const path = require("node:path");
const macHelperName = require("./secondfire-mac-helper.cjs"); // SECONDFIRE: distribution

// Check the actual app, including local packages built outside the release workflow.
module.exports = async ({ electronPlatformName, appOutDir, packager }, distribution = false) => {
  // SECONDFIRE: distribution
  if (electronPlatformName !== "darwin") return;
  const name = packager.appInfo.productFilename;
  const contents = path.join(appOutDir, `${name}.app`, "Contents");
  // Local builds may omit helpers unsupported by their SDK. Signed releases need all of them.
  // SECONDFIRE: distribution
  const required = distribution || packager.config.forceCodeSigning;
  const binaries = macHelperName.binaries(contents, required);
  if (!binaries.length) return;
  const architectures = execFileSync("lipo", ["-archs", path.join(contents, "MacOS", name)], {
    encoding: "utf8",
  })
    .trim()
    .split(/\s+/);
  for (const binary of binaries) {
    for (const arch of architectures) execFileSync("lipo", [binary, "-verify_arch", arch]);
  }
};
