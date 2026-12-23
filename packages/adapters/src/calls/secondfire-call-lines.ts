/** The few sentences the server itself asks the live voice to say while the bot checks. */
export type CallLine = "wait" | "still" | "approval" | "goodbye";
type CallLines = Record<CallLine, string>;

const EN: CallLines = {
  wait: "One moment, let me check.",
  still: "I'm here, still checking.",
  approval: "I need your approval in the chat.",
  goodbye: "Talk to you soon!",
};

/** One per language of the app. None of them says anything about the result. */
const LINES: Record<string, CallLines> = {
  en: EN,
  it: {
    wait: "Un attimo, guardo.",
    still: "Ci sono, sto guardando.",
    approval: "Mi serve la tua approvazione nella chat.",
    goodbye: "A presto!",
  },
  ar: {
    wait: "لحظة، سأتحقق.",
    still: "أنا هنا، ما زلت أتحقق.",
    approval: "أحتاج إلى موافقتك في المحادثة.",
    goodbye: "إلى اللقاء!",
  },
  de: {
    wait: "Einen Moment, ich schaue nach.",
    still: "Ich bin da, ich schaue noch nach.",
    approval: "Ich brauche deine Zustimmung im Chat.",
    goodbye: "Bis bald!",
  },
  es: {
    wait: "Un momento, lo miro.",
    still: "Aquí estoy, lo sigo mirando.",
    approval: "Necesito tu aprobación en el chat.",
    goodbye: "¡Hasta pronto!",
  },
  fr: {
    wait: "Un instant, je regarde.",
    still: "Je suis là, je regarde encore.",
    approval: "J'ai besoin de ton accord dans le chat.",
    goodbye: "À bientôt !",
  },
  he: {
    wait: "רגע, אני בודק.",
    still: "אני כאן, עדיין בודק.",
    approval: "אני צריך את האישור שלך בצ'אט.",
    goodbye: "להתראות!",
  },
  hi: {
    wait: "एक पल, देखता हूँ।",
    still: "मैं यहीं हूँ, अभी देख रहा हूँ।",
    approval: "मुझे चैट में आपकी मंज़ूरी चाहिए।",
    goodbye: "फिर मिलेंगे!",
  },
  id: {
    wait: "Sebentar, saya cek.",
    still: "Saya di sini, masih mengecek.",
    approval: "Saya butuh persetujuanmu di chat.",
    goodbye: "Sampai jumpa!",
  },
  ja: {
    wait: "少々お待ちください、確認します。",
    still: "はい、まだ確認しています。",
    approval: "チャットで承認をお願いします。",
    goodbye: "ではまた！",
  },
  ko: {
    wait: "잠시만요, 확인할게요.",
    still: "네, 아직 확인하고 있어요.",
    approval: "채팅에서 승인해 주세요.",
    goodbye: "또 봐요!",
  },
  nl: {
    wait: "Een moment, ik kijk even.",
    still: "Ik ben er, ik kijk nog.",
    approval: "Ik heb je goedkeuring nodig in de chat.",
    goodbye: "Tot snel!",
  },
  pl: {
    wait: "Chwileczkę, sprawdzam.",
    still: "Jestem, nadal sprawdzam.",
    approval: "Potrzebuję twojej zgody na czacie.",
    goodbye: "Do usłyszenia!",
  },
  pt: {
    wait: "Um momento, vou ver.",
    still: "Estou aqui, ainda vendo.",
    approval: "Preciso da sua aprovação no chat.",
    goodbye: "Até logo!",
  },
  ru: {
    wait: "Минутку, проверяю.",
    still: "Я здесь, ещё проверяю.",
    approval: "Мне нужно твоё одобрение в чате.",
    goodbye: "До связи!",
  },
  th: {
    wait: "รอสักครู่ ขอดูก่อน",
    still: "ยังอยู่ กำลังดูอยู่",
    approval: "ต้องการการอนุมัติของคุณในแชต",
    goodbye: "แล้วคุยกันใหม่!",
  },
  tr: {
    wait: "Bir dakika, bakıyorum.",
    still: "Buradayım, hâlâ bakıyorum.",
    approval: "Sohbette onayın gerekiyor.",
    goodbye: "Görüşürüz!",
  },
  uk: {
    wait: "Хвилинку, перевіряю.",
    still: "Я тут, ще перевіряю.",
    approval: "Мені потрібне твоє схвалення в чаті.",
    goodbye: "До зв'язку!",
  },
  vi: {
    wait: "Chờ một chút, để tôi xem.",
    still: "Tôi đây, vẫn đang xem.",
    approval: "Tôi cần bạn phê duyệt trong khung chat.",
    goodbye: "Hẹn gặp lại!",
  },
  zh: {
    wait: "稍等，我看一下。",
    still: "我在，还在看。",
    approval: "需要你在聊天中批准。",
    goodbye: "再见！",
  },
  "zh-tw": {
    wait: "稍等，我看一下。",
    still: "我在，還在看。",
    approval: "需要你在聊天中批准。",
    goodbye: "再見！",
  },
};

const TRADITIONAL_CHINESE = /^zh-(?:hant|tw|hk|mo)\b/;

/** The lines in the first of these languages that there are lines for. */
export function callLines(...languages: (string | null | undefined)[]): CallLines {
  for (const language of languages) {
    const tag = language?.trim().toLowerCase().replaceAll("_", "-") ?? "";
    const lines = LINES[TRADITIONAL_CHINESE.test(tag) ? "zh-tw" : tag.split("-")[0]!];
    if (lines) return lines;
  }
  return EN;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The words of a sentence without case or punctuation, in scripts without spaces too. */
export function spokenWords(text: string): string[] {
  return [...segmenter.segment(text.normalize("NFKC").toLowerCase())].flatMap((part) =>
    part.isWordLike ? [part.segment] : [],
  );
}

/** Whether the words are exactly that line. */
export function saysLine(words: string[], line: string): boolean {
  const expected = spokenWords(line);
  return words.length === expected.length && words.every((word, i) => word === expected[i]);
}

const CLARIFYING_WORDS_MAX = 8;
const ENDS_ASKING = /[?？؟]\s*$/u;
const PAUSES = /[,.!:…،。、，！：]/u;

/**
 * One short plain question, such as “What do you mean?”. A statement with a question attached
 * (“there is nothing, right?”) has a pause in it and does not count.
 */
export function onlyAsks(text: string): boolean {
  const asked = text.trim().replace(/^[¿¡]+/u, "");
  const words = spokenWords(asked).length;
  return (
    ENDS_ASKING.test(asked) && !PAUSES.test(asked) && words > 0 && words <= CLARIFYING_WORDS_MAX
  );
}

/** Whether a spoken line is mostly made of the words it was given to read. */
export function reads(text: string, given: string[]): boolean {
  const known = new Set(given);
  const words = spokenWords(text);
  return words.length > 0 && words.filter((word) => known.has(word)).length / words.length >= 0.75;
}

/** What is left to read after this line. Reading goes in order. */
export function leftToRead(text: string, given: string[]): string[] {
  let next = 0;
  for (const word of spokenWords(text)) next = given.indexOf(word, next) + 1 || next;
  return given.slice(next);
}
