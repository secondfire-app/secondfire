const path = require("node:path");
const { extraResources } = require("../package.json").build.mac;

module.exports = function macHelperName(folder) {
  const resource = extraResources.find(({ to }) => to.startsWith(`${folder}/`));
  if (!resource || resource.from !== `build/${resource.to}`) {
    throw new Error(`Missing Mac helper resource for ${folder}`);
  }
  return path.basename(resource.to);
};
