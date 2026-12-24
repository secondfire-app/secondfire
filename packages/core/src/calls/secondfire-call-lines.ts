/**
 * The few sentences a call says by itself: the server asks the live voice for them, and an app
 * says `wait` in a call by turns. One table, so both sound the same.
 */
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
