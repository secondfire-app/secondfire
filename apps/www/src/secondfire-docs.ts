import { koalaPublishedCopy } from "@rakazo/core/published-copy";
import { mobileDownloadUrl, showUpstreamProject } from "./secondfire-publisher";
import { GITHUB_URL, SETUP_PROMPT_URL, SITE_URL } from "./site";

const sourceFiles = `${GITHUB_URL}/blob/main/`;

function publishedLink(link: string, label: string, href: string) {
  if (href.startsWith(`${GITHUB_URL}/issues`)) return `[${label}](${SITE_URL}/support/)`;
  if (!href.startsWith(sourceFiles)) return link;
  const path = href.slice(sourceFiles.length);
  if (path === "SETUP_PROMPT.md") return `[${label}](${SETUP_PROMPT_URL})`;
  // Files outside the published guides are addressed relative to the checkout.
  return label.includes(path) ? label : `${label} (\`${path}\`)`;
}

/** Only the published guides change. Keep executable examples and image names intact. */
export function publishedGuide(markdown: string, slug: string) {
  if (showUpstreamProject) return markdown;
  let text = koalaPublishedCopy(markdown);
  if (slug === "mobile-app") {
    text = text.replace(
      /^## Install\n[\s\S]*?(?=^## )/m,
      `## Install\n\n[Download Secondfire for iOS or Android](${mobileDownloadUrl}).\n\n`,
    );
  }
  if (slug === "self-host") {
    // The marketplace templates install the upstream product.
    text = text.replace(/^## Hosting platforms\n[\s\S]*?(?=^## )/m, "");
  }
  return text
    .replaceAll("#from-rakazo", "#from-secondfire")
    .replaceAll("#reaching-rakazo-from-", "#reaching-secondfire-from-")
    .replace(/\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)/g, publishedLink);
}
