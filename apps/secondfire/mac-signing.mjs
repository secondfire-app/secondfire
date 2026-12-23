import { execFile } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export function signingIdentity(env = process.env) {
  const keychain = (env.SECONDFIRE_MAC_SIGNING_KEYCHAIN || env.KOALA_MAC_SIGNING_KEYCHAIN)?.trim();
  const identity = (env.SECONDFIRE_MAC_SIGNING_IDENTITY || env.KOALA_MAC_SIGNING_IDENTITY)?.trim();
  const rawDev =
    env.SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1 !== undefined
      ? env.SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1
      : env.KOALA_MAC_APPLE_DEVELOPMENT_SHA1;
  const development = rawDev?.trim();
  if (development !== undefined) {
    if (keychain || identity || !/^[a-f0-9]{40}$/i.test(development)) {
      throw new Error(
        "Set SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1 to a 40-digit hex fingerprint without dedicated keychain settings.",
      );
    }
    return {
      identity: development.toUpperCase(),
      keychain: path.join(homedir(), "Library/Keychains/login.keychain-db"),
      mode: "apple-development",
    };
  }
  if (!keychain && !identity) return null;
  if (!keychain || !path.isAbsolute(keychain) || !identity || identity === "-") {
    throw new Error(
      "Set a non-ad-hoc SECONDFIRE_MAC_SIGNING_IDENTITY and an absolute SECONDFIRE_MAC_SIGNING_KEYCHAIN.",
    );
  }
  return { keychain, identity, mode: "dedicated" };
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
      await signAsync({
        ...options,
        identity: signing.identity,
        keychain: signing.keychain,
        identityValidation: false,
        ...(signing.mode === "apple-development" ? { preEmbedProvisioningProfile: false } : {}),
      });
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
