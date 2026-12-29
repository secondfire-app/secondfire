import {
  botNameColor,
  cloudWhite,
  flameFill,
  flameLook,
  chatUserBubbleColors as originalBubble,
  resolvePersonaColorDef as originalColor,
} from "@secondfire/core";

/** What the Secondfire build writes on the page before it draws anything. */
export const RENDERER_MARK = "koalaPilot";

export function isSecondfireRenderer() {
  return (
    typeof document !== "undefined" && document.documentElement.dataset[RENDERER_MARK] === "true"
  );
}

function usesFlames() {
  return (
    isSecondfireRenderer() ||
    (typeof process !== "undefined" &&
      (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1")
  );
}

/** Resolve at the point of display. Editing a name or message never writes a converted color. */
export function resolvePersonaColorDef(identity: string, value?: string | null) {
  if (!usesFlames()) return originalColor(identity, value);
  const { color } = flameLook(value ?? "", identity);
  return originalColor(identity, flameFill(color));
}

export function chatUserBubbleColors(value: string, identity: string) {
  if (!usesFlames()) return originalBubble(value, identity);
  const { color: swatch } = flameLook(value, identity);
  if (swatch === cloudWhite) return;
  const color = flameFill(swatch);
  const bubble = originalBubble(color, identity);
  if (!bubble) return;
  // Darken the vivid hue until normal-sized white text is readable.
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
