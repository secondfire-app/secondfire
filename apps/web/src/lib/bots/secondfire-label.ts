import { botNameColor } from "@rakazo/core";
import { isSecondfireRenderer, resolvePersonaColorDef } from "@rakazo/secondfire-brand/bot-colors";
import { webDarkTokens, webLightTokens } from "@rakazo/ui-tokens";

export function botLabel(identity: string, value: string | undefined) {
  const { hex } = resolvePersonaColorDef(identity, value);
  if (!isSecondfireRenderer()) return hex;
  return `light-dark(${botNameColor(hex, webLightTokens)}, ${botNameColor(hex, webDarkTokens)})`;
}
