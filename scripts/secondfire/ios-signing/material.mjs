// Invented signing material for the iPhone release checks. A throwaway authority plays Apple, so the
// setup page and the signing script can be exercised together without a real account.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

export const TEAM = "INVENTED01";
const page = new URL("../../../apps/secondfire/ios-signing-setup.html", import.meta.url);

/** The functions of the setup page, without its interface. */
export function setupPage() {
  const source = /<script id="core">([\s\S]*?)<\/script>/.exec(readFileSync(page, "utf8"))[1];
  const context = vm.createContext({
    atob,
    btoa,
    crypto,
    Date,
    TextDecoder,
    TextEncoder,
    Uint8Array,
  });
  vm.runInContext(
    `${source}\nglobalThis.page = { createRequest, signingSecret, uploadSecret };`,
    context,
  );
  return context.page;
}

/** A second call on the same folder keeps the keys and issues a new certificate and profile. */
export async function inventMaterial(folder, changes = {}) {
  const {
    name = "Apple Distribution",
    days = 60,
    profile: changedProfile = (text) => text,
  } = changes;
  const at = (file) => path.join(folder, file);
  const openssl = (...args) =>
    execFileSync("openssl", args, { stdio: ["ignore", "pipe", "ignore"] });
  if (!existsSync(at("key.pem"))) {
    const { key, request } = await setupPage().createRequest();
    writeFileSync(at("key.pem"), key, { mode: 0o600 });
    writeFileSync(at("request.csr"), request);
  }
  if (!existsSync(at("authority.pem"))) {
    openssl("req", "-in", at("request.csr"), "-noout", "-verify");
    openssl(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "90",
      "-subj",
      "/CN=Invented authority",
      "-keyout",
      at("authority.key"),
      "-out",
      at("authority.pem"),
    );
    openssl(
      "genpkey",
      "-algorithm",
      "EC",
      "-pkeyopt",
      "ec_paramgen_curve:P-256",
      "-out",
      at("AuthKey_INVENTED01.p8"),
    );
  }
  writeFileSync(
    at("leaf.cnf"),
    "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n",
  );
  // Apple replaces the subject of the request with the name of the account.
  openssl(
    "req",
    "-new",
    "-key",
    at("key.pem"),
    "-subj",
    `/CN=${name}: Invented Person (${TEAM})/OU=${TEAM}`,
    "-out",
    at("named.csr"),
  );
  openssl(
    "x509",
    "-req",
    "-in",
    at("named.csr"),
    "-CA",
    at("authority.pem"),
    "-CAkey",
    at("authority.key"),
    "-set_serial",
    "7",
    "-days",
    String(days),
    "-sha256",
    "-extfile",
    at("leaf.cnf"),
    "-outform",
    "DER",
    "-out",
    at("certificate.cer"),
  );
  const certificate = readFileSync(at("certificate.cer"));
  const ends = new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  const plist = changedProfile(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>DeveloperCertificates</key><array><data>${certificate.toString("base64")}</data></array>
<key>Entitlements</key><dict>
<key>application-identifier</key><string>${TEAM}.app.secondfire.ios</string>
<key>com.apple.developer.team-identifier</key><string>${TEAM}</string>
<key>aps-environment</key><string>production</string>
<key>beta-reports-active</key><true/>
<key>get-task-allow</key><false/>
</dict>
<key>ExpirationDate</key><date>${ends}</date>
<key>Name</key><string>Invented profile</string>
<key>TeamIdentifier</key><array><string>${TEAM}</string></array>
<key>TeamName</key><string>Invented Person</string>
<key>UUID</key><string>00000000-0000-0000-0000-000000000000</string>
</dict></plist>
`);
  writeFileSync(at("profile.plist"), plist);
  openssl(
    "smime",
    "-sign",
    "-nodetach",
    "-binary",
    "-signer",
    at("authority.pem"),
    "-inkey",
    at("authority.key"),
    "-in",
    at("profile.plist"),
    "-outform",
    "DER",
    "-out",
    at("app.mobileprovision"),
  );
  return {
    key: readFileSync(at("key.pem"), "utf8"),
    certificate: new Uint8Array(certificate),
    profile: new Uint8Array(readFileSync(at("app.mobileprovision"))),
    apiKey: readFileSync(at("AuthKey_INVENTED01.p8"), "utf8"),
  };
}
