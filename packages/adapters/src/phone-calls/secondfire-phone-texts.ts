import type { PhoneAgentProblem } from "../voice/secondfire-phone-agent.js";

/** Why a call was not placed. */
export type PhoneRefusal = PhoneAgentProblem | "language" | "secret" | "server" | "bot_voice";

/** Why a call that was answered had to be closed. */
export type PhoneEnding = "opening" | "introduction" | "mute" | "lost" | "silence" | "hold";

type Texts = { it: string; en: string };
const PLACED = { it: "La chiamata non è partita.", en: "The call was not placed." };

/** What the owner reads, in Italian or in English. `voice` is the voice provider's name. */
const REFUSALS: Record<PhoneRefusal, (voice: string, bot: string) => Texts> = {
  retention: (voice) => ({
    it: `Il tuo account ${voice} non permette la conservazione zero dei dati, che per le telefonate è obbligatoria. ${PLACED.it} Serve un piano ${voice} che la includa, oppure un altro fornitore in Impostazioni → Voce.`,
    en: `Your ${voice} account does not allow zero data retention, which phone calls require. ${PLACED.en} Use a ${voice} plan that includes it, or choose another provider in Voice settings.`,
  }),
  model: (voice) => ({
    it: `Il tuo account ${voice} non permette il modello linguistico che le telefonate richiedono per la conservazione zero dei dati. ${PLACED.it} Controlla le restrizioni dell’account o scegli un altro fornitore in Impostazioni → Voce.`,
    en: `Your ${voice} account does not allow the language model phone calls require for zero data retention. ${PLACED.en} Check the account's restrictions, or choose another provider in Voice settings.`,
  }),
  voice: (voice) => ({
    it: `La voce scelta non è disponibile nel tuo account ${voice}. ${PLACED.it} Scegline un’altra in Impostazioni → Voce.`,
    en: `The chosen voice is not available in your ${voice} account. ${PLACED.en} Choose another in Voice settings.`,
  }),
  bot_voice: (voice, bot) => ({
    it: `La voce assegnata a ${bot} non è disponibile nel tuo account ${voice}. ${PLACED.it} Scegline un’altra nelle impostazioni di ${bot}.`,
    en: `The voice assigned to ${bot} is not available in your ${voice} account. ${PLACED.en} Choose another in ${bot}'s settings.`,
  }),
  key: (voice) => ({
    it: `${voice} non accetta la chiave collegata. ${PLACED.it} Controlla la chiave e i suoi permessi per gli agenti in Impostazioni → Voce.`,
    en: `${voice} does not accept the connected key. ${PLACED.en} Check the key and its agent permissions in Voice settings.`,
  }),
  secret: (voice) => ({
    it: `La chiave di ${voice} non è più disponibile. ${PLACED.it} Ricollega ${voice} in Impostazioni → Voce.`,
    en: `The ${voice} key is no longer available. ${PLACED.en} Connect ${voice} again in Voice settings.`,
  }),
  credit: (voice) => ({
    it: `Il tuo account ${voice} ha finito il credito. ${PLACED.it}`,
    en: `Your ${voice} account is out of credit. ${PLACED.en}`,
  }),
  language: (voice) => ({
    it: `Con ${voice} per ora si telefona solo in italiano o in inglese, perché solo in queste lingue c’è l’avviso iniziale obbligatorio. ${PLACED.it}`,
    en: `Phone calls with ${voice} are only possible in Italian or English for now, because only these have the required opening notice. ${PLACED.en}`,
  }),
  server: (voice) => ({
    it: `Il server che riceve le telefonate non offre ancora le voci ${voice}. ${PLACED.it} Riprova tra poco. Se succede ancora, avvisa chi gestisce il server.`,
    en: `The server that takes phone calls does not offer ${voice} voices yet. ${PLACED.en} Try again shortly. If it happens again, tell whoever runs the server.`,
  }),
  refused: (voice) => ({
    it: `${voice} non ha accettato le impostazioni della telefonata. ${PLACED.it}`,
    en: `${voice} did not accept the phone call's settings. ${PLACED.en}`,
  }),
  unavailable: (voice) => ({
    it: `${voice} non è pronto per la telefonata. ${PLACED.it} Riprova tra poco.`,
    en: `${voice} is not ready for the phone call. ${PLACED.en} Try again shortly.`,
  }),
};

const ENDINGS: Record<PhoneEnding, Texts> = {
  opening: {
    it: "Dopo la risposta la voce non si è aperta, quindi la chiamata è stata chiusa.",
    en: "The voice did not open after the call was answered, so the call was closed.",
  },
  introduction: {
    it: "La presentazione non è arrivata per intero, quindi la chiamata è stata chiusa.",
    en: "The introduction did not get through in full, so the call was closed.",
  },
  mute: {
    it: "La voce non rispondeva più, quindi la chiamata è stata chiusa.",
    en: "The voice stopped replying, so the call was closed.",
  },
  lost: {
    it: "Il collegamento con la voce è caduto, quindi la chiamata è stata chiusa.",
    en: "The connection to the voice was lost, so the call was closed.",
  },
  silence: {
    it: "Dall’altra parte non parlava più nessuno. Forse era una segreteria. La chiamata è stata chiusa.",
    en: "Nobody was speaking on the other side any more. It may have been voicemail. The call was closed.",
  },
  hold: {
    it: "La linea in attesa è rimasta muta troppo a lungo, quindi la chiamata è stata chiusa.",
    en: "The line was silent on hold for too long, so the call was closed.",
  },
};

const LEFT = (voice: string, agent: string): Texts => ({
  it: `Nel tuo account ${voice} può essere rimasto un agente temporaneo di una telefonata: ${agent}. Se lo trovi, eliminalo.`,
  en: `Your ${voice} account may still hold a temporary agent of a phone call: ${agent}. If you find it, delete it.`,
});

/** The language the owner reads the app in. */
export type Reader = { locale?: string | null; timezone?: string | null } | null | undefined;
const languageOf = (reader: Reader) =>
  reader?.locale?.split("-")[0]?.toLowerCase() === "it" ? "it" : "en";
const inWords = (texts: Texts, reader: Reader) => texts[languageOf(reader)];

export const refusalText = (reader: Reader, why: PhoneRefusal, voice: string, bot = "") =>
  inWords(REFUSALS[why](voice, bot), reader);
export const endingText = (reader: Reader, why: PhoneEnding) => inWords(ENDINGS[why], reader);
export const leftAgentText = (reader: Reader, voice: string, agent: string) =>
  inWords(LEFT(voice, agent), reader);

/** When an agent was made, as its account shows it to this person. */
export function leftAgentTime(reader: Reader, at: number) {
  const time = (timeZone: string) =>
    new Intl.DateTimeFormat(languageOf(reader), {
      dateStyle: "medium",
      timeStyle: "long",
      timeZone,
    }).format(at);
  try {
    return time(reader?.timezone ?? "UTC");
  } catch {
    return time("UTC");
  }
}
