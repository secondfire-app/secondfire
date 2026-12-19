import {
  botNameColor,
  cloudWhite,
  flameLook,
  chatUserBubbleColors as originalBubble,
  resolvePersonaColorDef as originalColor,
} from "@rakazo/core";

export function isKoalaRenderer() {
  return typeof document !== "undefined" && document.documentElement.dataset.koalaPilot === "true";
}

function usesFlames() {
  return (
    isKoalaRenderer() ||
    (typeof process !== "undefined" && process.env.EXPO_PUBLIC_KOALA_PILOT === "1")
  );
}

/** Resolve at the point of display. Editing a name or message never writes a converted color. */
export function resolvePersonaColorDef(identity: string, value?: string | null) {
  return originalColor(identity, usesFlames() ? flameLook(value ?? "", identity).color : value);
}

export function chatUserBubbleColors(value: string, identity: string) {
  if (!usesFlames()) return originalBubble(value, identity);
  const { color } = flameLook(value, identity);
  if (color === cloudWhite) return;
  const bubble = originalBubble(color, identity);
  if (!bubble) return;
  // Keep the bright fill on the avatar and the same hue behind normal-sized white text.
  return {
    ...bubble,
    background: botNameColor(color, { muted: bubble.foreground, foreground: "#000000" }),
  };
}

export function senderTint(
  hex: string | undefined,
  surface: { muted: string; foreground: string; mutedForeground: string },
) {
  if (!hex) return surface.mutedForeground;
  return usesFlames() ? botNameColor(hex, surface) : hex;
}
