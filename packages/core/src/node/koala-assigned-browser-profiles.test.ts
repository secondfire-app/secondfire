import { expect, it } from "vitest";
import { assignedBrowserProfiles } from "./browser-launch.js";
import { stopAssignedBrowsersCommand } from "./desktop-runtime.js";
import { koalaAssignedBrowserProfiles } from "./koala-assigned-browser-profiles.js";

it("scans assigned browser profiles under the Koala desktop root", () => {
  const upstream = assignedBrowserProfiles.find((line) => line.includes("browser-profile-"));
  expect(upstream).toBe("for marker in /tmp/rakazo/browser-profile-*; do");
  expect(koalaAssignedBrowserProfiles()).toContain(
    "for marker in /tmp/koala-desktop/browser-profile-*; do",
  );
  const stop = stopAssignedBrowsersCommand();
  expect(stop).toContain("for marker in /tmp/koala-desktop/browser-profile-*; do");
  expect(stop).not.toContain("/tmp/rakazo/browser-profile-");
});
