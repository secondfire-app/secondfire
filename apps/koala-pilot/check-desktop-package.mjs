import { execFileSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const authorAddresses = /ghcr\.io\/elie222|rakazo\.com|elie222/i;
const visibleName = /rakazo/i;
const aboutFile = /^(Info\.plist|InfoPlist\.strings|Credits\.(rtf|html))$/;
const overlap = "ghcr.io/elie222".length - 1;

export function assertNoAuthorAddressIn(value, source) {
  const match = authorAddresses.exec(value);
  if (match) throw new Error(`Original author address "${match[0]}" in ${source}`);
}

function aboutText(file) {
  try {
    return execFileSync("plutil", ["-convert", "xml1", "-o", "-", file], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return readFileSync(file, "utf8");
  }
}

// Info.plist, localized InfoPlist.strings, and Credits are what the About window shows.
// LICENSE and NOTICE keep the original attribution and are not part of this scan.
export async function assertNoRakazoInAbout(entry) {
  const info = await lstat(entry);
  if (info.isDirectory()) {
    const base = path.basename(entry);
    if (base === "LICENSE" || base === "NOTICE") return;
    for (const name of await readdir(entry)) {
      if (name === "LICENSE" || name === "NOTICE") continue;
      await assertNoRakazoInAbout(path.join(entry, name));
    }
    return;
  }
  if (!aboutFile.test(path.basename(entry))) return;
  const match = visibleName.exec(aboutText(entry));
  if (match) throw new Error(`Visible name "${match[0]}" in ${entry}`);
}

// ASAR file contents are stored uncompressed. Scan them along with unpacked resources.
export async function assertNoAuthorAddresses(entry) {
  const info = await lstat(entry);
  if (info.isDirectory()) {
    for (const name of await readdir(entry)) {
      await assertNoAuthorAddresses(path.join(entry, name));
    }
  } else if (info.isFile()) {
    let tail = "";
    for await (const chunk of createReadStream(entry, { encoding: "latin1" })) {
      const sample = tail + chunk;
      assertNoAuthorAddressIn(sample, entry);
      tail = sample.slice(-overlap);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const entries = process.argv.slice(2);
  if (entries.length === 0) throw new Error("Provide the desktop bundle or mounted app path.");
  for (const entry of entries) {
    await assertNoAuthorAddresses(entry);
    await assertNoRakazoInAbout(entry);
    console.log(`No original author addresses in ${entry}`);
    console.log(`No rakazo in Info.plist or About strings in ${entry}`);
  }
}
