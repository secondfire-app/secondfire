import type { SiteCopy } from "./i18n/site.js";
import { CHANGELOG_PATH, SITE_NAME } from "./site.js";

// Keep this module usable from the edge handler without loading Astro or the marketing checkout.
export const showUpstreamProject = SITE_NAME !== "Secondfire";
export const supportPath = "/docs/troubleshooting/";
const desktopGuide = "/docs/desktop-app/";
const mobileGuide = "/docs/mobile-app/";

type Link = { label: string; href: string; external?: boolean };
type Section = { heading: string; links: Link[] };

export function secondfireNavigation(nav: SiteCopy["nav"]): Link[] {
  return [
    { label: nav.docs, href: "/docs/" },
    { label: nav.integrations, href: "/docs/integrations/" },
  ];
}

/** Link only to pages shipped with the public site. */
function publishedSections(copy: SiteCopy): Section[] {
  const labels = copy.footer.links;
  return [
    {
      heading: labels.product,
      links: [...secondfireNavigation(copy.nav), { label: labels.changelog, href: CHANGELOG_PATH }],
    },
    {
      heading: labels.resources,
      links: [
        { label: labels.selfHosted, href: "/docs/self-host/" },
        { label: "Mac, Windows, Linux", href: desktopGuide },
        { label: "iOS, Android", href: mobileGuide },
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

export function secondfireFooter(copy: SiteCopy) {
  return publishedSections(copy).map((section) => [section]);
}
