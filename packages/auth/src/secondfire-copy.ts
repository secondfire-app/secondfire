import { isSecondfirePilot } from "@secondfire/core";
import { secondfirePublisherCopy } from "@secondfire/core/published-copy";

// Translate the template before substituting names, addresses and links.
export function secondfireDisplayCopy(template: string) {
  return isSecondfirePilot()
    ? secondfirePublisherCopy(template)
        .replaceAll("rakazo.com", "secondfire.app")
        .replace(/\b(?:Rakazo|Koala Team|Pixel)\b/gi, "Secondfire")
    : template.replace(/\bRakazo\b/g, "Secondfire");
}
