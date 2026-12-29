import { botAvatarPhoto } from "@secondfire/contracts";
import type { PortraitBot } from "@secondfire/core";
import { flameNotification, portraitValue } from "@secondfire/core";

export const portraitKey = (bot: PortraitBot, look: boolean) =>
  look ? `portrait:\n${portraitValue(bot)}` : undefined;

export function portraitIcon(bot: PortraitBot, look: boolean) {
  if (!look) return;
  return botAvatarPhoto(bot.color) ?? flameNotification({ id: bot.id, color: portraitValue(bot) });
}

type Raster = Promise<string | undefined>;
const available = new WeakSet<Raster>();

/** Publish the menu immediately. A versioned photo can finish after the other rows. */
export function trayPortrait(source: string, image: Raster, refresh?: () => void): Raster {
  if (!refresh || source.startsWith("data:") || available.has(image)) return image;
  void image.then((icon) => {
    if (!icon) return;
    available.add(image);
    refresh();
  });
  return Promise.resolve(undefined);
}
