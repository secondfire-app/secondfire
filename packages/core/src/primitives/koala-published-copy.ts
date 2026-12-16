/** Only for authored copy. Preserve command names, package scopes and file paths in examples. */
export function koalaPublishedCopy(text: string): string {
  return text
    .replace(/(?:<!-- KOALA: brand -->\n| \/\/ KOALA: brand(?=\n))/g, "")
    .replace(/(?:app\.)?rakazo\.com\b/g, "secondfire.app")
    .replaceAll("rakazo.example.com", "secondfire.app")
    .replace(
      /(?<![a-zA-Z0-9_/.@])(?:Rakazo|Koala Team)(?![a-zA-Z0-9_]|\.[A-Za-z]|-\*)/g,
      "Secondfire",
    );
}
