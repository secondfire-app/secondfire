import { botAvatarPhoto } from "@secondfire/contracts";
import type { PortraitBot } from "@secondfire/core";
import { flameNotification, portraitValue } from "@secondfire/core";
import { newLookShown } from "./look-shown";

export const portraitKey = (bot: PortraitBot) =>
  newLookShown() ? `portrait:\n${portraitValue(bot)}` : undefined;

export function portraitIcon(bot: PortraitBot) {
  if (!newLookShown()) return;
  return botAvatarPhoto(bot.color) ?? flameNotification({ id: bot.id, color: portraitValue(bot) });
}
