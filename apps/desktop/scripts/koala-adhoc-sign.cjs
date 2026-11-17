// Koala fork: local Mac builds have no Apple developer certificate. electron-builder is told to
// skip signing (`mac.identity=null`), so it never looks in the keychain, and this afterPack hook
// gives the finished app an ad hoc signature instead: Apple silicon refuses to start an app whose
// signature does not match its contents. Such an app is not notarized, so macOS still asks the
// person to allow it the first time.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

module.exports = async function koalaAdhocSign(context) {
  if (context.electronPlatformName !== "darwin") return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app], {
    stdio: "inherit",
  });
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
};
