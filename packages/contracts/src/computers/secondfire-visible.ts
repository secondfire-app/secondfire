/** Letters that can pass for Latin ones. */
const ALIKE = ["Cyrillic", "Greek", "Armenian", "Cherokee"]
  .map((script) => `\\p{Script=${script}}`)
  .join("");
/** Characters that nobody can see, or that turn the words around them. Tabs and line ends are not among them. */
const UNSEEN =
  "[\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Co}\\p{Cs}\\u2800\\0-\\x08\\x0e-\\x1f\\x7f-\\x84\\x86-\\x9f]";
const named = (char: string) =>
  `[U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`;

/**
 * The words of a page with nothing in them that reads otherwise than it is. What cannot be seen is
 * written out, and so is each letter of another alphabet in the middle of a Latin word or address.
 */
export function visible(value: string) {
  // Made here and not for the module: the apps load this file, and only the server runs it.
  const latin = /\p{Script=Latin}/u;
  const alike = new RegExp(`[${ALIKE}]`, "gu");
  // What makes a sign an emoji stays with it.
  const unseen = new RegExp(`(?!(?<=\\p{Emoji})\\ufe0f)${UNSEEN}`, "gu");
  return value
    .replace(/\S+/g, (word) =>
      latin.test(word) ? word.replace(alike, (char) => char + named(char)) : word,
    )
    .replace(unseen, named);
}
