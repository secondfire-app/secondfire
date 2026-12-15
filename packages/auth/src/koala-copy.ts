// Translate the template before substituting names, addresses and links.
export function koalaDisplayCopy(template: string) {
  return process.env.KOALA_PILOT === "1"
    ? template.replace(/\b(?:Rakazo|Koala Team)\b/gi, "Pixel")
    : template;
}
