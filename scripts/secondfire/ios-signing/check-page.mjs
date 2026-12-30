// Walks the iPhone signing setup page in one browser with invented files, from file:// as its reader opens it.
// Usage: node scripts/secondfire/ios-signing/check-page.mjs <chromium|firefox|webkit>
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { inventMaterial } from "./material.mjs";

const name = process.argv[2] ?? "chromium";
const web = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const browser = await web("@playwright/test")[name].launch({
  executablePath: process.env.BROWSER_EXECUTABLE || undefined,
});
const folder = mkdtempSync(path.join(tmpdir(), "ios-page-"));
try {
  const page = await browser.newPage({ acceptDownloads: true });
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  page.on("request", (request) => {
    if (!/^(?:file|blob):/.test(request.url())) faults.push("network request");
  });
  await page.goto(new URL("../../../apps/secondfire/ios-signing-setup.html", import.meta.url).href);
  await page.getByText("La rete è attiva. Staccala prima di continuare.").waitFor();
  await page.context().setOffline(true);
  await page.getByText("La rete è staccata.").waitFor();
  const save = async (button, file, saved = file) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: button }).click(),
    ]);
    assert.equal(download.suggestedFilename(), file);
    await download.saveAs(path.join(folder, saved));
    return readFileSync(path.join(folder, saved), "utf8");
  };
  await save("Salva la chiave", "secondfire-chiave.pem", "key.pem");
  await save("Salva la richiesta", "secondfire-richiesta.certSigningRequest", "request.csr");
  await inventMaterial(folder);
  const choose = (label, file) => page.getByLabel(label).setInputFiles(path.join(folder, file));
  await choose("Chiave salvata", "key.pem");
  await choose("Profilo di Apple", "app.mobileprovision");
  await choose("Certificato di Apple", "authority.pem");
  await page.getByText("Il file .cer non è il certificato di Apple.").waitFor();
  assert.ok(await page.getByRole("button", { name: "Salva il primo testo" }).isDisabled());
  await choose("Certificato di Apple", "certificate.cer");
  await page.getByText("Se sono validi lo decide Apple.").waitFor();
  await choose("Chiave API di Apple", "AuthKey_INVENTED01.p8");
  await page.getByLabel("Issuer ID").fill("00000000-0000-4000-8000-000000000000");
  await page.getByText("La chiave è leggibile e").waitFor();
  // Both texts come out of one visit, so the network is unplugged once for them.
  for (const [button, secret, kind] of [
    ["Salva il primo testo", "SECONDFIRE_IOS_SIGNING", "ios-signing"],
    ["Salva il secondo testo", "SECONDFIRE_APP_STORE_CONNECT", "app-store-connect"],
  ]) {
    const text = await save(button, `${secret}.txt`);
    assert.equal(JSON.parse(Buffer.from(text, "base64")).kind, kind);
  }
  assert.deepEqual(faults, []);
  console.log(`The setup page works in ${name}.`);
} finally {
  await browser.close();
  rmSync(folder, { recursive: true, force: true });
}
