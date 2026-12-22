import type { mentionSpans } from "./group-mentions.js";

/**
 * The text without the `@` of every stretch that belongs to a person picked from the list, so it
 * is not read again as a bot with a longer name ("@Giulia Prova" with "Giulia" picked) or as the
 * word for everyone. Any other mention stays, "@everyone" next to a person called "Everyone" too.
 */
export function withoutSelectedPeople(
  text: string,
  people: readonly { name: string }[],
  spansOf: typeof mentionSpans,
): string {
  const names = people.map((person) => person.name.trim());
  let rest = text;
  for (const { start, name } of spansOf(text, names)) {
    if (name.toLowerCase() === "everyone" && !names.includes(name)) continue;
    // Same length, and still no gap before the next word.
    rest = `${rest.slice(0, start)}•${rest.slice(start + 1)}`;
  }
  return rest;
}
