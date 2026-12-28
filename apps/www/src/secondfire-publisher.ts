import { secondfireCompany } from "@secondfire/core/published-copy";
import { showUpstreamProject } from "./secondfire-links";
import { DISCORD_URL, GITHUB_URL, X_URL } from "./site";

export { showUpstreamProject };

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
