import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Clones must inherit localized permission messages without overriding their own app names.
export async function clearPixelNames(contents: string) {
  if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) !== "1") return;
  const resources = path.join(contents, "Resources");
  for (const locale of await readdir(resources, { withFileTypes: true })) {
    if (!locale.isDirectory() || !locale.name.endsWith(".lproj")) continue;
    const file = path.join(resources, locale.name, "InfoPlist.strings");
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace(/^"CFBundle(?:Display)?Name" = "Secondfire";$/gm, ""));
  }
}
