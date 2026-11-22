/**
 * Koala fork, nome e ruolo (21/11/2026) and barra dell'owner (22/11/2026). The lines of an
 * agent's system context that say who it is (koala-identity.prompt.ts puts them together), and
 * the filter that keeps them out of what people read: a model once answered with them, and the
 * sidebar showed «Your name is Giulia and your role is Designer. You are an AI assistant, not a
 * person…» as the agent's last message. They are instructions for the model, never a message nor
 * a preview.
 */
export const KOALA_IDENTITY_NOT_A_PERSON =
  "You are an AI assistant, not a person: never say or suggest that you are a human being, and if someone asks, say plainly that you are an AI assistant.";

export function koalaIdentityName(name: string, role?: string | null): string {
  return role ? `Your name is ${name} and your role is ${role}.` : `Your name is ${name}.`;
}

export function koalaIdentitySignatureRule(signature: string): string {
  return `When you introduce yourself to someone, or sign a message, an email or a document, use exactly this signature: «${signature}».`;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NOT_A_PERSON = escaped(KOALA_IDENTITY_NOT_A_PERSON);
/** A name or a role as the instruction writes it: one line, no full stop inside. */
const WORDS = "[^\\n.]{1,200}";
const INSTRUCTION = [
  // The name alone is taken out only before the next line: «Your name is John, right?» is talk.
  new RegExp(`(?:Your name is ${WORDS}\\.\\s*)?${NOT_A_PERSON}`, "g"),
  new RegExp(`Your name is ${WORDS} and your role is ${WORDS}\\.`, "g"),
  new RegExp(
    `${escaped(koalaIdentitySignatureRule("\u0000")).replace("\u0000", "[^»\\n]{0,300}")}`,
    "g",
  ),
];

/** `text` without the agent's system lines about its name, its role and its signature. */
export function koalaWithoutIdentityInstruction(text: string): string {
  if (
    !text.includes("Your name is") &&
    !text.includes("not a person") &&
    !text.includes("exactly this signature")
  )
    return text;
  const cleaned = INSTRUCTION.reduce((rest, line) => rest.replace(line, ""), text);
  if (cleaned === text) return text;
  return cleaned
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
