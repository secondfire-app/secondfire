import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);

const guides = [
  [
    "apps/web/src/pages/auth/FirstAccountSetup.tsx",
    "https://secondfire.app/docs/self-host-accounts/#first-account-setup-link",
  ],
  [
    "apps/web/src/pages/settings/ServerAdminRow.tsx",
    "https://secondfire.app/docs/self-host-accounts/#server-admin-setup",
  ],
  [
    "apps/web/src/pages/settings/messaging/DeploymentMessagingSection.tsx",
    "https://secondfire.app/docs/self-host-integrations/#messaging-apps",
  ],
];

test("published setup guides do not point at the original project", async () => {
  for (const [file, href] of guides) {
    const source = await readFile(new URL(file, root), "utf8");
    const lines = source.split("\n");
    const line = lines.findIndex((item) => item.includes(`href="${href}"`));
    assert.notEqual(line, -1, `${file} lost ${href}`);
    assert.match(lines[line - 1], /SECONDFIRE: brand/, `${file} lost the brand marker`);
    assert.equal(source.includes("github.com"), false, `${file} points at the original project`);
  }
});
