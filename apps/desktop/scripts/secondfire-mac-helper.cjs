const { lstatSync } = require("node:fs");
const path = require("node:path");
const { extraResources } = require("../package.json").build.mac;

function macHelperName(folder) {
  const resource = extraResources.find(({ to }) => to.startsWith(`${folder}/`));
  if (!resource || resource.from !== `build/${resource.to}`) {
    throw new Error(`Missing Mac helper resource for ${folder}`);
  }
  return path.basename(resource.to);
}

module.exports = macHelperName;
module.exports.binaries = function binaries(contents, required) {
  const files = [];
  for (const helper of ["speech", "point", "mac-apps", "mini-chat"]) {
    const file = path.join(contents, "Resources", helper, macHelperName(helper));
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!required && !stat) continue;
    if (!stat?.isFile() || !(stat.mode & 0o111))
      throw new Error(`Missing executable Mac helper: ${file}`);
    files.push(file);
  }
  return files;
};
