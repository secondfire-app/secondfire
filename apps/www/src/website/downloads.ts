import { isCloudMetadataHost, isInternalHostname } from "@secondfire/contracts/network-host";
import * as z from "zod";

const text = z.string().trim().min(1);
const unpublished = z.strictObject({
  label: text,
  status: z.enum(["private", "unavailable"]),
});
const release = z.strictObject({
  label: text,
  status: z.literal("public"),
  fileType: z.string().regex(/^[a-z0-9]+(?:\.[a-z0-9]+)*$/i),
  architecture: text,
  version: text,
  href: z.string(),
});

export function parseDownloads(input: unknown, approvedHosts: readonly string[]) {
  const published = release.refine(({ href, fileType }) => {
    const url = URL.parse(href);
    if (!url) return false;
    const { hostname, pathname } = url;
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      href.startsWith(`https://${hostname}/`) &&
      !/[\s\\]/.test(href) &&
      z.regexes.domain.test(hostname) &&
      !isInternalHostname(hostname) &&
      !isCloudMetadataHost(hostname) &&
      !/\.(?:lan|home|home\.arpa|corp|test|invalid|example|onion)$/.test(hostname) &&
      approvedHosts.includes(hostname) &&
      pathname.toLowerCase().endsWith(`.${fileType.toLowerCase()}`)
    );
  }, "Expected a matching package on an approved public HTTPS host.");
  const platforms = z.array(z.discriminatedUnion("status", [unpublished, published]));
  return z.strictObject({ desktop: platforms, mobile: platforms }).parse(input);
}

// Only list a URL after the package has been released and approved for the public site.
const approvedHosts: readonly string[] = [];
export const downloads = parseDownloads(
  {
    desktop: [
      { label: "macOS", status: "private" },
      { label: "Windows", status: "unavailable" },
      { label: "Linux", status: "unavailable" },
    ],
    mobile: [
      { label: "iPhone", status: "private" },
      { label: "Android", status: "private" },
    ],
  },
  approvedHosts,
);
