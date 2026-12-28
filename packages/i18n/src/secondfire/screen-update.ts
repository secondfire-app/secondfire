/** What an app too old for a screen reads in its place. The web server writes it, where no catalog is loaded. */
const TEXTS = {
  en: "Update the app to see the screen",
  it: "Aggiorna l’app per vedere lo schermo",
};

/** In the language the phone asks for first, or in English. */
export function screenUpdateText(acceptLanguage = "") {
  const lang = /^\s*it\b/i.test(acceptLanguage) ? "it" : "en";
  return { lang, text: TEXTS[lang] };
}
