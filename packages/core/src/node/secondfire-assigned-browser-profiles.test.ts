import { expect, it } from "vitest";
import { assignedBrowserProfiles } from "./browser-launch.js";
import { stopAssignedBrowsersCommand } from "./desktop-runtime.js";
import { secondfireAssignedBrowserProfiles } from "./secondfire-assigned-browser-profiles.js";

it("scans assigned browser profiles under the desktop runtime root", () => {
  const upstream = assignedBrowserProfiles.find((line) => line.includes("browser-profile-"));
  expect(upstream).toBe("for marker in /tmp/rakazo/browser-profile-*; do");
  expect(secondfireAssignedBrowserProfiles()).toContain(
    "for marker in /tmp/secondfire-desktop/browser-profile-*; do",
  );
  const stop = stopAssignedBrowsersCommand();
  expect(stop).toContain("for marker in /tmp/secondfire-desktop/browser-profile-*; do");
  expect(stop).not.toContain("/tmp/rakazo/browser-profile-");
});
