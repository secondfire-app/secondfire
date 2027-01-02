import { i18n } from "@lingui/core";

export function localizeSecondfireIntegrationCopy(text: string): string {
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
    case "Manage Meta ad campaigns, audiences, and performance":
      return i18n._({
        id: "Manage Meta ad campaigns, audiences, and performance",
        message: "Manage Meta ad campaigns, audiences, and performance",
      });
    case "Manage WhatsApp Business accounts, templates, and messages":
      return i18n._({
        id: "Manage WhatsApp Business accounts, templates, and messages",
        message: "Manage WhatsApp Business accounts, templates, and messages",
      });
    case "Manage Meta apps, webhooks, and developer docs":
      return i18n._({
        id: "Manage Meta apps, webhooks, and developer docs",
        message: "Manage Meta apps, webhooks, and developer docs",
      });
    case "Query search performance and site data":
      return i18n._({
        id: "Query search performance and site data",
        message: "Query search performance and site data",
      });
    case "Query GA4 reports and realtime analytics":
      return i18n._({
        id: "Query GA4 reports and realtime analytics",
        message: "Query GA4 reports and realtime analytics",
      });
    case "Explore datasets and run SQL queries":
      return i18n._({
        id: "Explore datasets and run SQL queries",
        message: "Explore datasets and run SQL queries",
      });
    case "Search places, routes, and weather":
      return i18n._({
        id: "Search places, routes, and weather",
        message: "Search places, routes, and weather",
      });
    case "Inspect designs, components, and variables":
      return i18n._({
        id: "Inspect designs, components, and variables",
        message: "Inspect designs, components, and variables",
      });
    case "Manage projects, deployments, and logs":
      return i18n._({
        id: "Manage projects, deployments, and logs",
        message: "Manage projects, deployments, and logs",
      });
    case "Manage repositories, issues, and merge requests":
      return i18n._({
        id: "Manage repositories, issues, and merge requests",
        message: "Manage repositories, issues, and merge requests",
      });
    case "Search conversations, contacts, and help articles":
      return i18n._({
        id: "Search conversations, contacts, and help articles",
        message: "Search conversations, contacts, and help articles",
      });
    case "Search and manage files and folders":
      return i18n._({
        id: "Search and manage files and folders",
        message: "Search and manage files and folders",
      });
    case "Manage audiences, campaigns, and reports":
      return i18n._({
        id: "Manage audiences, campaigns, and reports",
        message: "Manage audiences, campaigns, and reports",
      });
    case "Manage payments, catalog, and orders":
      return i18n._({
        id: "Manage payments, catalog, and orders",
        message: "Manage payments, catalog, and orders",
      });
    case "Query SEO, keyword, and domain analytics":
      return i18n._({
        id: "Query SEO, keyword, and domain analytics",
        message: "Query SEO, keyword, and domain analytics",
      });
    case "Query backlinks, keywords, and site audits":
      return i18n._({
        id: "Query backlinks, keywords, and site audits",
        message: "Query backlinks, keywords, and site audits",
      });
    case "Search sales calls and transcripts":
      return i18n._({
        id: "Search sales calls and transcripts",
        message: "Search sales calls and transcripts",
      });
    case "Send emails and manage domains and audiences":
      return i18n._({
        id: "Send emails and manage domains and audiences",
        message: "Send emails and manage domains and audiences",
      });
    case "Manage feature flags and experiments":
      return i18n._({
        id: "Manage feature flags and experiments",
        message: "Manage feature flags and experiments",
      });
    case "Query traces, events, and SLOs":
      return i18n._({
        id: "Query traces, events, and SLOs",
        message: "Query traces, events, and SLOs",
      });
    case "Manage droplets, apps, and databases":
      return i18n._({
        id: "Manage droplets, apps, and databases",
        message: "Manage droplets, apps, and databases",
      });
    case "Manage task lists and to-dos":
      return i18n._({
        id: "Manage task lists and to-dos",
        message: "Manage task lists and to-dos",
      });
    case "Read and send Google Chat messages":
      return i18n._({
        id: "Read and send Google Chat messages",
        message: "Read and send Google Chat messages",
      });
    default:
      if (i18n.locale !== "it" || !Object.hasOwn(i18n.messages, text)) return text;
      return /* lingui-extract-ignore */ i18n._({ id: text, message: text });
  }
}
