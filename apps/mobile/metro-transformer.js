const lingui = require("./koala-lingui-transformer.cjs"); // SECONDFIRE: translations

const upstream = require(process.env.RAKAZO_UPSTREAM_BABEL_TRANSFORMER);

module.exports = {
  ...upstream,
  transform: (params) =>
    params.filename.endsWith(".po") ? lingui.transform(params) : upstream.transform(params),
};
