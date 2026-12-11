import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export function signingIdentity() {
  const keychain = process.env.KOALA_MAC_SIGNING_KEYCHAIN?.trim();
  const identity = process.env.KOALA_MAC_SIGNING_IDENTITY?.trim();
  if (!keychain && !identity) return null;
  if (!keychain || !path.isAbsolute(keychain) || !identity || identity === "-") {
    throw new Error(
      "Set a non-ad-hoc KOALA_MAC_SIGNING_IDENTITY and an absolute KOALA_MAC_SIGNING_KEYCHAIN.",
    );
  }
  return { keychain, identity };
}

export function macSigningOptions(signing) {
  if (!signing) return { identity: "-" };
  return {
    identity: "-",
    timestamp: "none",
    preAutoEntitlements: false,
    // The builder's identity discovery excludes untrusted self-signed certificates.
    sign: async (options) => {
      const { signAsync } = await import("@electron/osx-sign");
      await signAsync({ ...options, ...signing, identityValidation: false });
    },
  };
}

export async function signDmg(file, { identity, keychain }) {
  await exec("/usr/bin/codesign", [
    "--sign",
    identity,
    "--keychain",
    keychain,
    "--timestamp=none",
    file,
  ]);
  await exec("/usr/bin/codesign", ["--verify", file]);
}
