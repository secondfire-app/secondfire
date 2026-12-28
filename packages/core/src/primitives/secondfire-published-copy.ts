export const secondfireCompany = "Koala Manager";

/** Match the publisher's legal name, never the independent Inbox Zero integration. */
export function secondfirePublisherCopy(text: string): string {
  return text.replace(/\bInbox(?:\s|&nbsp;)+Zero,?(?:\s|&nbsp;)+Inc\b\.?/gi, secondfireCompany);
}

/** Only for authored copy. Preserve command names, package scopes and file paths in examples. */
export function secondfirePublishedCopy(text: string): string {
  return secondfirePublisherCopy(text)
    .replace(/(?:<!-- SECONDFIRE: brand -->\n| \/\/ SECONDFIRE: brand(?=\n))/g, "")
    .replace(/(?:app\.)?rakazo\.com\b/g, "secondfire.app")
    .replaceAll("rakazo.example.com", "secondfire.app")
    .replace(
      /(?<![a-zA-Z0-9_/.@])(?:Secondfire|Koala Team)(?![a-zA-Z0-9_]|\.[A-Za-z]|-\*)/g,
      "Secondfire",
    );
}
