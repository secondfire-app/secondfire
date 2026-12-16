// Translate the template before substituting names, addresses and links.
export function koalaDisplayCopy(template: string) {
  return process.env.KOALA_PILOT === "1"
    ? template
        .replaceAll("rakazo.com", "secondfire.app")
        .replace(/\b(?:Rakazo|Koala Team|Pixel)\b/gi, "Secondfire")
    : template;
}
