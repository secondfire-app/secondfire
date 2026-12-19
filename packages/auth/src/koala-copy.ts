import { isSecondfirePilot } from "@rakazo/core";
import { secondfirePublisherCopy } from "@rakazo/core/published-copy";

// Translate the template before substituting names, addresses and links.
export function koalaDisplayCopy(template: string) {
  return isSecondfirePilot()
    ? secondfirePublisherCopy(template)
        .replaceAll("rakazo.com", "secondfire.app")
        .replace(/\b(?:Rakazo|Koala Team|Pixel)\b/gi, "Secondfire")
    : template;
}
