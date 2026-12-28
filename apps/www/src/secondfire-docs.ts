import { secondfirePublishedCopy } from "@secondfire/core/published-copy";
import { showUpstreamProject, supportPath } from "./secondfire-links";
import { GITHUB_URL, SETUP_PROMPT_URL, SITE_URL } from "./site";

const sourceFiles = `${GITHUB_URL}/blob/main/`;

function publishedLink(link: string, label: string, href: string) {
  if (href.startsWith(`${GITHUB_URL}/issues`)) return "contact your server administrator";
  if (!href.startsWith(sourceFiles)) return link;
  const path = href.slice(sourceFiles.length);
  if (path === "SETUP_PROMPT.md") return `[${label}](${SETUP_PROMPT_URL})`;
  // Files outside the published guides are addressed relative to the checkout.
  return label.includes(path) ? label : `${label} (\`${path}\`)`;
}

/** Only the published guides change. Keep executable examples and image names intact. */
export function publishedGuide(markdown: string, slug: string) {
  if (showUpstreamProject) return markdown;
  let text = secondfirePublishedCopy(markdown);
  if (slug === "mobile-app" || slug === "desktop-app") {
    // Both installation sections advertise packages distributed by the upstream project.
    text = text.replace(/^## Install\n[\s\S]*?(?=^## )/m, "");
  }
  if (slug === "self-host") {
    // The marketplace templates install the upstream product.
    text = text
      .replace(/^## Hosting platforms\n[\s\S]*?(?=^## )/m, "")
      .replace(
        /^Attach a diagnostics report to a \[self-host issue\]\([^)]+\):$/m,
        `Check the [troubleshooting guide](${SITE_URL}${supportPath}) and generate a diagnostics report:`,
      );
  }
  return text
    .replaceAll("#from-rakazo", "#from-secondfire")
    .replaceAll("#reaching-rakazo-from-", "#reaching-secondfire-from-")
    .replace(/\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)/g, publishedLink);
}
