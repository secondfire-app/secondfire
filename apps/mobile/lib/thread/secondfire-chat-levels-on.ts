/**
 * Whether the open chat must wait for the server's level: a Secondfire build, under the current
 * flag or the one older build instructions set, or a chat that already carries a level.
 */
export function chatLevelsOn(chat: { voiceLocalOnly?: boolean } | null | undefined) {
  return (
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1" ||
    chat?.voiceLocalOnly !== undefined
  );
}
