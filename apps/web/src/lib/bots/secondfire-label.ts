import { botNameColor } from "@rakazo/core";
import { isKoalaRenderer, resolvePersonaColorDef } from "@rakazo/koala-brand/bot-colors";
import { webDarkTokens, webLightTokens } from "@rakazo/ui-tokens";

export function botLabel(identity: string, value: string | undefined) {
  const { hex } = resolvePersonaColorDef(identity, value);
  if (!isKoalaRenderer()) return hex;
  return `light-dark(${botNameColor(hex, webLightTokens)}, ${botNameColor(hex, webDarkTokens)})`;
}
