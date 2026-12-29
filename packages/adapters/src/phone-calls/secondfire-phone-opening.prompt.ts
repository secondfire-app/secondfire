/**
 * What the call agent says word for word as the line opens: who is calling, that it is an AI and
 * that the call is transcribed. Undefined for a language without a checked text, where the agent
 * introduces itself in its own words.
 */
export function phoneOpening(language: string, name: string | undefined) {
  if (language === "it") {
    const notice = "La chiamata viene trascritta.";
    return {
      notice,
      text: `Salve, sono un assistente di intelligenza artificiale e chiamo per conto di ${name ?? "chi mi ha incaricato"}. ${notice} Ha un momento?`,
    };
  }
  if (language === "en") {
    const notice = "This call is transcribed.";
    return {
      notice,
      text: `Hello, I'm an AI assistant calling on behalf of ${name ?? "the person I work for"}. ${notice} Do you have a moment?`,
    };
  }
  return undefined;
}
