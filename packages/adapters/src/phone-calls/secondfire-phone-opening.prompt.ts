/** The languages with a checked introduction. A phone agent calls in no other. */
export const PHONE_OPENING_LANGUAGES = ["it", "en"] as const;
export type PhoneOpeningLanguage = (typeof PHONE_OPENING_LANGUAGES)[number];

/**
 * What the call agent says word for word to everyone who comes on the line. Nothing else may be
 * said or done until they have heard all of it: that this is an AI, for whom it calls, and that
 * the call is transcribed. The `question` comes after.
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
    text: `${greeting} ${identity} ${notice}`,
    required: [identity, notice],
    question,
  };
}

/** Sent after a long silence the other person had asked for. */
export const PHONE_STILL_THERE =
  "The line has been silent for a long time. Ask once, briefly, whether they are still there. Without an answer the call ends.";

/** Read out by the phone network itself when the voice cannot speak any more. */
export const PHONE_APOLOGY: Record<PhoneOpeningLanguage, string> = {
  it: "Questa è una chiamata automatica. C'è un problema tecnico e la chiamata termina qui. Arrivederci.",
  en: "This is an automated call. There is a technical problem and the call ends here. Goodbye.",
};
