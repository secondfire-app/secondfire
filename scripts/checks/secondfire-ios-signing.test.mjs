import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { inventMaterial, setupPage } from "../secondfire/ios-signing/material.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const { parse } = createRequire(path.join(root, "packages/core/package.json"))("yaml");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const page = setupPage();
const issuer = "00000000-0000-4000-8000-000000000000";
const work = mkdtempSync(path.join(tmpdir(), "ios-signing-"));
const material = (changes) => inventMaterial(work, changes);
let good;

before(async () => {
  good = await material();
});
after(() => rmSync(work, { recursive: true, force: true }));

describe("iPhone signing setup page", () => {
  it("makes two secrets the signing script accepts", async () => {
    const { secret } = await page.signingSecret(good.key, good.certificate, good.profile);
    const upload = await page.uploadSecret("AuthKey_INVENTED01.p8", good.apiKey, ` ${issuer} `);
    const result = spawnSync(
      "python3",
      [path.join(root, "apps/secondfire/ios-testflight.test.py")],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          SECONDFIRE_IOS_SIGNING: secret,
          SECONDFIRE_APP_STORE_CONNECT: upload,
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
  });

  it("refuses files that do not belong together", async () => {
    const sign = ({ key, certificate, profile }) => page.signingSecret(key, certificate, profile);
    const other = await material({ days: 61 });
    const { key: otherKey } = await page.createRequest();
    const refusals = [
      [{ ...good, key: otherKey }, /non corrisponde/],
      [{ ...good, profile: other.profile }, /altro certificato/],
      [{ ...good, certificate: good.profile }, /./],
      [await material({ name: "Apple Development" }), /Apple Distribution/],
      [
        await material({
          days: 1,
          profile: (text) => text.replace(/<date>[^<]*/, "<date>2020-01-01T00:00:00Z"),
        }),
        /scaduto/,
      ],
      [
        await material({
          profile: (text) => text.replaceAll("app.secondfire.ios", "app.secondfire.other"),
        }),
        /non è per/,
      ],
      [
        await material({ profile: (text) => text.replace(/<key>aps-environment.*\n/, "") }),
        /Push Notifications/,
      ],
      [
        await material({
          profile: (text) =>
            text.replace("<key>Name</key>", "<key>ProvisionedDevices</key><array/><key>Name</key>"),
        }),
        /App Store Connect/,
      ],
    ];
    for (const [files, message] of refusals) await assert.rejects(sign(files), { message });
    await assert.rejects(sign({ ...good, key: good.apiKey }), /La chiave \.pem non è leggibile/);
    await assert.rejects(page.uploadSecret("key.p8", good.apiKey, issuer), /nome del file/);
    await assert.rejects(
      page.uploadSecret("AuthKey_INVENTED01.p8", good.key, issuer),
      /La chiave \.p8 non è leggibile/,
    );
    await assert.rejects(
      page.uploadSecret("AuthKey_INVENTED01.p8", good.apiKey, "short"),
      /Issuer ID/,
    );
  });

  it("cannot reach the network", () => {
    const html = read("apps/secondfire/ios-signing-setup.html");
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /connect-src|(?:src|href)="|fetch\(|https?:/);
  });
});

describe("iPhone TestFlight workflow", () => {
  const workflow = read(".github/workflows/secondfire-ios-testflight.yml");
  const action = read(".github/actions/secondfire-ios-build/action.yml");
  const beforeSigning = workflow.slice(0, workflow.indexOf("\n  sign:"));

  it("starts only by hand and takes no input", () => {
    assert.match(workflow, /\non:\n {2}workflow_dispatch:\n\npermissions:/);
  });

  it("shows secrets only to the approved signing job", () => {
    assert.match(workflow.slice(beforeSigning.length), /environment: secondfire-ios-testflight/);
    assert.doesNotMatch(beforeSigning + action, /secrets\.|environment:/);
    const signing = workflow.slice(beforeSigning.length);
    const recheck = signing.indexOf("ios-testflight.py gate");
    assert.ok(recheck > 0 && recheck < signing.indexOf("secrets.SECONDFIRE"));
    const installs = /pnpm|npm |setup-node|secondfire-ios-build/;
    assert.doesNotMatch(workflow.slice(beforeSigning.length), installs);
  });

  it("pins the Xcode Apple accepts", () => {
    assert.doesNotMatch(workflow + action, /Xcode_\*|xcode-select/);
    for (const text of [workflow, action]) assert.match(text, /ios-testflight\.py xcode/);
  });

  it("requires only checks that every pull request reports", () => {
    const { jobs, on } = parse(read(".github/workflows/secondfire-checks.yml"));
    assert.equal(on.pull_request, null, "A filter would leave required checks pending.");
    const names = Object.values(jobs).flatMap(({ name, strategy, if: condition }) => {
      assert.equal(condition, undefined, `${name} may not run.`);
      const [[key, values]] = Object.entries(strategy?.matrix ?? { "": [""] });
      return values.map((value) => name.replace(`\${{ matrix.${key} }}`, value));
    });
    const { rules } = JSON.parse(read("apps/secondfire/ios-branch-ruleset.json"));
    const required = rules.find(({ type }) => type === "required_status_checks").parameters;
    for (const { context } of required.required_status_checks)
      assert.ok(names.includes(context), context);
    assert.equal(required.required_status_checks.length, 14);
  });

  it("pins every action and uses no cache", () => {
    for (const [, name] of (workflow + action).matchAll(/uses: (\S+)/g))
      if (!name.startsWith("./")) assert.match(name, /@[0-9a-f]{40}$/);
    assert.doesNotMatch(workflow + action, /actions\/cache|setup-workspace|cache:/);
  });
});
