import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const baseFile = "apps/web/src/pages/auth/secondfire-setup-guides.ts";
const publishedBase =
  "https://github.com/secondfire-app/secondfire/blob/secondfire/linea-attiva/docs";

const guides = [
  [
    "apps/web/src/pages/auth/FirstAccountSetup.tsx",
    'setupGuide("self-host-accounts", "first-account-setup-link")',
  ],
  [
    "apps/web/src/pages/settings/ServerAdminRow.tsx",
    'setupGuide("self-host-accounts", "server-admin-setup")',
  ],
  [
    "apps/web/src/pages/settings/messaging/DeploymentMessagingSection.tsx",
    'setupGuide("self-host-integrations", "messaging-apps")',
  ],
];

test("setup guides share one address until the site is published", async () => {
  const base = await readFile(new URL(baseFile, root), "utf8");
  const addresses = base.match(/https:\/\/[^"'`\s]+/g) ?? [];
  assert.deepEqual(addresses, [publishedBase]);
  for (const [file, call] of guides) {
    const source = await readFile(new URL(file, root), "utf8");
    const lines = source.split("\n");
    const line = lines.findIndex((item) => item.includes(call));
    assert.notEqual(line, -1, `${file} lost ${call}`);
    assert.match(lines[line - 1], /SECONDFIRE: brand/, `${file} lost the brand marker`);
    assert.equal(source.includes("secondfire.app/docs"), false, `${file} still uses the site`);
    assert.equal(source.includes("github.com"), false, `${file} should use the shared address`);
  }
});
