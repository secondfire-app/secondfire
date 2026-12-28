/** What an app that shows no key reads in place of a screen. The web server writes it, where no catalog is loaded. */
const TEXTS = {
  en: {
    old: "Update the app to see the screen",
    android: "Pilot’s screen is not available on Android yet",
  },
  it: {
    old: "Aggiorna l’app per vedere lo schermo",
    android: "Lo schermo di Pilot non è ancora disponibile su Android",
  },
};

/** In the language the phone asks for first, or in English. */
export function screenUpdateText(acceptLanguage = "", userAgent = "") {
  const lang = /^\s*it\b/i.test(acceptLanguage) ? "it" : "en";
  return { lang, text: TEXTS[lang][/\bAndroid\b/.test(userAgent) ? "android" : "old"] };
}
