import { secondfireCompany } from "@rakazo/core/published-copy";
import {
  AFFILIATE_PROGRAM_URL,
  DISCORD_URL,
  GITHUB_URL,
  SITE_NAME,
  SITE_URL,
  STATUS_URL,
  X_URL,
} from "./site";

export const showUpstreamProject = SITE_NAME !== "Secondfire";
export const mobileDownloadUrl = `${SITE_URL}/download/`;

type FooterSection<Link> = { heading: string; links: Link[] };

export function footerColumns<Link extends { href: string }>(
  product: FooterSection<Link>,
  resources: FooterSection<Link>,
  alternatives: FooterSection<Link>,
  company: FooterSection<Link>,
  marketplaces: FooterSection<Link>,
) {
  if (showUpstreamProject) return [[product, resources], [alternatives], [company, marketplaces]];
  const excluded = [GITHUB_URL, AFFILIATE_PROGRAM_URL, STATUS_URL];
  return [[product], [resources, alternatives], [company]].map((column) =>
    column.map((section) => ({
      ...section,
      links: section.links.filter(({ href }) => !excluded.includes(href)),
    })),
  );
}

export const softwareAttribution = showUpstreamProject
  ? { codeRepository: GITHUB_URL, license: `${GITHUB_URL}/blob/main/LICENSE` }
  : { license: "https://www.apache.org/licenses/LICENSE-2.0" };

// A publisher's address and social accounts belong to that organization alone.
export const publisherDetails = showUpstreamProject
  ? {
      address: {
        "@type": "PostalAddress",
        streetAddress: "131 Continental Dr, Suite 305",
        addressLocality: "Newark",
        addressRegion: "DE",
        postalCode: "19713",
        addressCountry: "US",
      },
      sameAs: [GITHUB_URL, X_URL, DISCORD_URL],
      parentOrganization: {
        "@type": "Organization",
        name: "Inbox Zero Inc.",
        url: "https://www.getinboxzero.com/",
      },
    }
  : { parentOrganization: { "@type": "Organization", name: secondfireCompany } };
