const upstream = require("../mobile/metro-transformer");

const authorUrl =
  /https?:\/\/(?:[\w.-]*rakazo\.com(?![\w-])|github\.com\/(?:elie222|rakazobot)\/rakazo|play\.google\.com\/store\/apps\/details\?id=com\.rakazo\.app|apps\.apple\.com\/app\/rakazo\/id6801531099|(?:[\w-]+\.)*ingest(?:\.[\w-]+)?\.sentry\.io(?![\w-])|u\.expo\.dev(?![\w-]))[^\s"'<>)]*/gi;

function omitAddresses(value) {
  return value
    .replace(/[\w.+-]+@rakazo\.com(?![\w-])/gi, "")
    .replace(authorUrl, "")
    .replace(
      /(?<![\w.-])(?:u\.expo\.dev|(?:[\w-]+\.)*ingest(?:\.[\w-]+)?\.sentry\.io)(?![\w-])/gi,
      "",
    )
    .replaceAll("elie222/rakazo", "");
}

// Keep ids, protocols and registry values intact. Lingui has already assigned its ids.
function displayCopy(value) {
  return value.replace(
    /(?<![\w./@])(?:Koala Team|Rakazo)(?=s\b|[^a-zA-Z0-9_:/]|$)(?!\.[a-zA-Z0-9])/g,
    "Secondfire",
  );
}

function omitUpstreamDestinations() {
  return {
    name: "secondfire-mobile-destinations",
    post({ ast }) {
      for (const comment of ast.comments ?? []) comment.value = omitAddresses(comment.value);
    },
    visitor: {
      StringLiteral({ node, parent }, state) {
        node.value = omitAddresses(node.value);
        // Lingui emits JSON.parse with a serialized catalog. Never rewrite its keys.
        if (state.filename?.endsWith(".po") && node.value.startsWith("{")) {
          node.value = JSON.stringify(JSON.parse(node.value), (_, value) =>
            typeof value === "string" ? displayCopy(value) : value,
          );
        } else if (
          parent.type === "ObjectProperty" &&
          parent.value === node &&
          ["message", "connectionName"].includes(parent.key.name)
        ) {
          node.value = displayCopy(node.value);
        }
      },
      TemplateElement({ node }, state) {
        const clean = (value) =>
          state.filename?.endsWith("/deployment/self-update.ts")
            ? displayCopy(omitAddresses(value))
            : omitAddresses(value);
        node.value.raw = clean(node.value.raw);
        if (node.value.cooked !== null) node.value.cooked = clean(node.value.cooked);
      },
    },
  };
}

module.exports = {
  ...upstream,
  transform(params) {
    return upstream.transform({
      ...params,
      plugins: [...(params.plugins ?? []), omitUpstreamDestinations],
    });
  },
};
