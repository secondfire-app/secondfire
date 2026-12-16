import type { HomeCopy } from "./i18n/home.js";
import { CHANGELOG_PATH, SITE_NAME, SITE_URL } from "./site.js";

// Keep this module usable from the edge handler without loading Astro or the marketing checkout.
export const showUpstreamProject = SITE_NAME !== "Secondfire";
export const supportPath = "/docs/troubleshooting/";
export const desktopGuide = "/docs/desktop-app/";
export const mobileGuide = "/docs/mobile-app/";

type Link = { label: string; href: string; external?: boolean };
type Section = { heading: string; links: Link[] };

export function secondfireNavigation(nav: HomeCopy["nav"]): Link[] {
  return [
    { label: nav.docs, href: "/docs/" },
    { label: nav.integrations, href: "/docs/integrations/" },
  ];
}

/** Link only to pages shipped with the public site. */
function publishedSections(copy: HomeCopy): Section[] {
  const labels = copy.footer.links;
  return [
    {
      heading: labels.product,
      links: [...secondfireNavigation(copy.nav), { label: labels.changelog, href: CHANGELOG_PATH }],
    },
    {
      heading: labels.resources,
      links: [
        { label: copy.selfHost.heading, href: "/docs/self-host/" },
        { label: copy.platforms.desktop, href: desktopGuide },
        { label: copy.platforms.mobile, href: mobileGuide },
      ],
    },
    {
      heading: labels.company,
      links: [
        { label: labels.brand, href: "/brand/" },
        { label: labels.support, href: supportPath },
      ],
    },
  ];
}

export function secondfireFooter(copy: HomeCopy) {
  return publishedSections(copy).map((section) => [section]);
}

export function secondfireSiteIndex(copy: HomeCopy) {
  const links = publishedSections(copy).flatMap((section) => section.links);
  return `

## Site index

- [Agent instructions](${SITE_URL}/llms.txt)
${links.map(({ label, href }) => `- [${label}](${SITE_URL}${href})`).join("\n")}
`;
}
