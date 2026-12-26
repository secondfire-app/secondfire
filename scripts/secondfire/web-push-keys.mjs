import { createECDH } from "node:crypto";
import { writeFileSync } from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("Provide a new file outside the repository.");
const pair = createECDH("prime256v1");
const publicKey = pair.generateKeys().toString("base64url");
const privateKey = pair.getPrivateKey().toString("base64url");
writeFileSync(
  file,
  `WEB_PUSH_PUBLIC_KEY=${publicKey}\nWEB_PUSH_PRIVATE_KEY=${privateKey}\nWEB_PUSH_CONTACT=\n`,
  { mode: 0o600, flag: "wx" },
);
