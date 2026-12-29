import type { PhoneCallLine } from "@secondfire/contracts";
import { saysAll } from "../voice/secondfire-phone-agent.js";

/** The languages with a checked introduction. A phone agent calls in no other. */
export const PHONE_OPENING_LANGUAGES = ["it", "en"] as const;
export type PhoneOpeningLanguage = (typeof PHONE_OPENING_LANGUAGES)[number];

/**
 * What the call agent says word for word as the line opens. Nothing else may be said or done until
 * the other person has heard every `required` part: that this is an AI, for whom it calls, and
 * that the call is transcribed.
 */
export function phoneOpening(language: PhoneOpeningLanguage, name: string | undefined) {
  const [greeting, identity, notice, question] = {
    it: [
      "Salve,",
      `sono un assistente di intelligenza artificiale e chiamo per conto di ${name ?? "chi mi ha incaricato"}.`,
      "La chiamata viene trascritta.",
      "Ha un momento?",
    ],
    en: [
      "Hello,",
      `I'm an AI assistant calling on behalf of ${name ?? "the person I work for"}.`,
      "This call is transcribed.",
      "Do you have a moment?",
    ],
  }[language] as [string, string, string, string];
  return {
    text: `${greeting} ${identity} ${notice} ${question}`,
    required: [identity, notice],
  };
}

/** An agent's line is written down only once the phone network has played it to the end. */
export function wasIntroduced(
  { required }: { required: string[] },
  transcript: readonly PhoneCallLine[],
) {
  return transcript.some((line) => line.speaker === "agent" && saysAll(line.text, required));
}

/** Read out by the phone network itself when the voice cannot speak any more. */
export const PHONE_APOLOGY: Record<PhoneOpeningLanguage, string> = {
  it: "Questa è una chiamata automatica. C'è un problema tecnico e la chiamata termina qui. Arrivederci.",
  en: "This is an automated call. There is a technical problem and the call ends here. Goodbye.",
};
