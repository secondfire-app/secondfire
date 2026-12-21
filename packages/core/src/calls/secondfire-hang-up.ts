// Both session stores close the live client synchronously. Limit Stop to the button's
// own call stack so a later disconnect, account change or replacement cannot inherit it.
let pressedFor: string | undefined;

export function hangUpAndStop(botId: string, hangUp: () => void) {
  pressedFor = botId;
  try {
    hangUp();
  } finally {
    pressedFor = undefined;
  }
}

export function takeVoiceStop(botId?: string) {
  if (!botId || pressedFor !== botId) return;
  pressedFor = undefined;
  return "stop" as const;
}
