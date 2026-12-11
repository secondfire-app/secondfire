import { i18n } from "@lingui/core";

export function localizeKoalaIntegrationCopy(text: string): string {
  if (!i18n.locale) return text;
  switch (text) {
    case "Manage repositories, issues, and pull requests":
      return i18n._({
        id: "Manage repositories, issues, and pull requests",
        message: "Manage repositories, issues, and pull requests",
      });
    case "Query SERP, keyword, backlink, and SEO data":
      return i18n._({
        id: "Query SERP, keyword, backlink, and SEO data",
        message: "Query SERP, keyword, backlink, and SEO data",
      });
    case "Run coding tasks in your T3 Code environment":
      return i18n._({
        id: "Run coding tasks in your T3 Code environment",
        message: "Run coding tasks in your T3 Code environment",
      });
    case "Copy the /mcp URL from T3 Code (Use T3 Code in another app) and choose Auto access when approving.":
      return i18n._({
        id: "Copy the /mcp URL from T3 Code (Use T3 Code in another app) and choose Auto access when approving.",
        message:
          "Copy the /mcp URL from T3 Code (Use T3 Code in another app) and choose Auto access when approving.",
      });
    default:
      return text;
  }
}
