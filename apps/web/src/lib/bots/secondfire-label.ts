import { botNameColor } from "@secondfire/core";
import {
  isSecondfireRenderer,
  resolvePersonaColorDef,
} from "@secondfire/secondfire-brand/bot-colors";
import { webDarkTokens, webLightTokens } from "@secondfire/ui-tokens";

export function botLabel(identity: string, value: string | undefined) {
  const { hex } = resolvePersonaColorDef(identity, value);
  if (!isSecondfireRenderer()) return hex;
  return `light-dark(${botNameColor(hex, webLightTokens)}, ${botNameColor(hex, webDarkTokens)})`;
}
