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

function omitUpstreamDestinations() {
  return {
    name: "koala-mobile-destinations",
    post({ ast }) {
      for (const comment of ast.comments ?? []) comment.value = omitAddresses(comment.value);
    },
    visitor: {
      StringLiteral({ node }) {
        node.value = omitAddresses(node.value);
      },
      TemplateElement({ node }) {
        node.value.raw = omitAddresses(node.value.raw);
        if (node.value.cooked !== null) node.value.cooked = omitAddresses(node.value.cooked);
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
