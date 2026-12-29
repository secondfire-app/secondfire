import { botAvatarPhoto } from "@secondfire/contracts";
import type { PortraitBot } from "@secondfire/core";
import { flameNotification, portraitValue } from "@secondfire/core";

export const portraitKey = (bot: PortraitBot, look: boolean) =>
  look ? `portrait:\n${portraitValue(bot)}` : undefined;

export function portraitIcon(bot: PortraitBot, look: boolean) {
  if (!look) return;
  return botAvatarPhoto(bot.color) ?? flameNotification({ id: bot.id, color: portraitValue(bot) });
}
