import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const authorAddresses = /ghcr\.io\/elie222|rakazo\.com|elie222/i;
const overlap = "ghcr.io/elie222".length - 1;

export function assertNoAuthorAddressIn(value, source) {
  const match = authorAddresses.exec(value);
  if (match) throw new Error(`Original author address "${match[0]}" in ${source}`);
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
    console.log(`No original author addresses in ${entry}`);
  }
}
