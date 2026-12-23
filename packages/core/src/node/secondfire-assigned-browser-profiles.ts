import { assignedBrowserProfiles } from "./browser-launch.js";

const UPSTREAM_PROFILE_MARKER = "/tmp/rakazo/browser-profile-";

/** Assigned-browser scan lines, with profile markers under the Koala desktop root. */
export function secondfireAssignedBrowserProfiles(root = "/tmp/koala-desktop"): string[] {
  const marker = `${root}/browser-profile-`;
  return assignedBrowserProfiles.map((line) =>
    line.includes(UPSTREAM_PROFILE_MARKER)
      ? line.replaceAll(UPSTREAM_PROFILE_MARKER, marker)
      : line,
  );
}
