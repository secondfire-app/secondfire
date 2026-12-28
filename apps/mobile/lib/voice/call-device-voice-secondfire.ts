import { recognitionLocaleTag } from "@secondfire/core";
import { deviceLanguage, getActiveUiLocale } from "../i18n/i18n";
import { deviceVoices, voiceForBot } from "./bot-voices";

/** The phone's voice for a call the server cannot voice: the bot's own if it speaks the call's language. */
export async function callDeviceVoice(botId: string | undefined) {
  const language = recognitionLocaleTag(getActiveUiLocale(), await deviceLanguage());
  const own = botId ? await voiceForBot(botId) : undefined;
  const spoken = (await deviceVoices()).find(({ identifier }) => identifier === own)?.language;
  return { language, voice: sameLanguage(spoken, language) ? own : undefined };
}

function sameLanguage(a: string | undefined, b: string) {
  return a?.split(/[-_]/)[0]?.toLowerCase() === b.split("-")[0]?.toLowerCase();
}
