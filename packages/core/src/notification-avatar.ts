import type { KoalaAppearance } from "@rakazo/contracts";
import { BotAvatarValueSchema, parseBotAvatarValue } from "@rakazo/contracts";
import { resolvePersonaColorDef } from "./bot-avatar-colors.js";
import { koalaLogoParts } from "./koala-forms.js";
import { KOALA_LOGO_BACKGROUND, KOALA_LOGO_TONES, koalaLogoNoseColor } from "./koala-logo.js";
import { logoAvatarTraits } from "./logo-avatar-traits.js";

/** A static notification portrait, with the same identity, saved photo and silhouette as chat. */
export function notificationAvatarSource(bot: {
  id: string;
  color: string;
  avatarSet?: string | null;
  koalaAppearance?: KoalaAppearance;
}): string {
  const parsed = BotAvatarValueSchema.safeParse(bot.color).success
    ? parseBotAvatarValue(bot.color)
    : null;
  if (parsed?.kind === "image") return parsed.imageUrl;
  const color = resolvePersonaColorDef(
    bot.id,
    parsed && "color" in parsed ? parsed.color : bot.color,
  ).hex;
  let viewBox: string;
  let body: string;
  {
    const fill = logoAvatarTraits(bot.id, color).color;
    const tones = KOALA_LOGO_TONES;
    const nose = koalaLogoNoseColor(bot.id, fill);
    viewBox = "0 0 56 56";
    const polygons = koalaLogoParts(bot.koalaAppearance)
      .flatMap((part) => part.polygons.map((polygon) => ({ ...polygon, part: part.name })))
      .map(
        ({ tone, points, part }) =>
          `<polygon points="${points}" fill="${tone === "fondo" ? (part === "naso" ? nose : KOALA_LOGO_BACKGROUND) : tones[tone]}"/>`,
      )
      .join("");
    body = `<rect width="56" height="56" rx="12" fill="${KOALA_LOGO_BACKGROUND}"/><g transform="translate(4 4) scale(0.8571428571)">${polygons}</g>`;
  }
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="${viewBox}">${body}</svg>`)}`;
}
