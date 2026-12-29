// SECONDFIRE: flames
import { flameNotification, notificationAvatarSource as originalSource } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
// SECONDFIRE: look
import { portraitIcon, portraitKey, trayPortrait } from "../../secondfire-look/portrait-icon";

// SECONDFIRE: flames
const notificationAvatarSource =
  (import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT)
    ? flameNotification
    : originalSource;

const ICON_SIZE = 96;

// Chromium and Electron do not reliably draw SVG notification icons.
function rasterizeAvatar(source: string, size = ICON_SIZE): Promise<string | undefined> {
  return bestEffort(
    "draw notification avatar",
    new Promise<string>((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext("2d");
          if (!context) return reject(new Error("Canvas unavailable"));
          context.drawImage(image, 0, 0, size, size);
          resolve(canvas.toDataURL("image/png"));
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error("Avatar could not be decoded"));
      image.src = source;
    }),
  );
}

type IconCache = Map<string, Promise<string | undefined>>;
export function trayIcon(
  bot: Parameters<typeof notificationAvatarSource>[0],
  previousIcons: IconCache,
  nextIcons: IconCache,
  refreshPortraits?: () => void, // SECONDFIRE: look
) {
  // SECONDFIRE: look
  const avatar = portraitIcon(bot, !!refreshPortraits) ?? notificationAvatarSource(bot);
  // The original menu uses a generated silhouette to avoid waiting on the network.
  const source =
    refreshPortraits || avatar.startsWith("data:image/svg+xml,")
      ? avatar
      : notificationAvatarSource({ ...bot, color: "" });
  const image = nextIcons.get(source) ?? previousIcons.get(source) ?? rasterizeAvatar(source, 32);
  nextIcons.set(source, image);
  void image.then((icon) => {
    if (!icon && nextIcons.get(source) === image) nextIcons.delete(source);
  });
  return trayPortrait(source, image, refreshPortraits); // SECONDFIRE: look
}

type AvatarBot = { id: string; color: string; avatarSet?: string | null };

const icons = new Map<string, { key: string; icon?: string }>();

// SECONDFIRE: look
const avatarKey = (bot: AvatarBot, look: boolean) =>
  portraitKey(bot, look) ?? `${bot.avatarSet ?? ""}\n${bot.color}`;

/** Renders these bots' icons ahead of their notifications and forgets every other bot. */
// SECONDFIRE: look
export function prepareNotificationIcons(bots: readonly AvatarBot[], look = false) {
  const ids = new Set(bots.map((bot) => bot.id));
  for (const id of icons.keys()) if (!ids.has(id)) icons.delete(id);
  for (const bot of bots) {
    const key = avatarKey(bot, look); // SECONDFIRE: look
    if (icons.get(bot.id)?.key === key) continue;
    const entry: { key: string; icon?: string } = { key };
    icons.set(bot.id, entry);
    const source = portraitIcon(bot, look) ?? notificationAvatarSource(bot); // SECONDFIRE: look
    if (!source.startsWith("data:image/svg+xml,")) {
      entry.icon = source;
      continue;
    }
    void rasterizeAvatar(source).then((icon) => {
      if (icon) entry.icon = icon;
      else if (icons.get(bot.id) === entry) icons.delete(bot.id);
    });
  }
}

/** The bot's prepared avatar, or undefined to keep the browser default. */
// SECONDFIRE: look
export function notificationIcon(bot: AvatarBot, look = false): string | undefined {
  const entry = icons.get(bot.id);
  return entry?.key === avatarKey(bot, look) ? entry.icon : undefined;
}
