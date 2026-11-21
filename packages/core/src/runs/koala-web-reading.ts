/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026). With the space setting on,
 * web_fetch reads any site without asking. Opening an address still sends that address to the
 * site, so once outside content entered the turn (an email or a page could have written the
 * request) an address that carries data asks again, once and for that site. These helpers decide
 * what "carries data" means; the gate in run-tool-gate.ts decides when they are consulted.
 */

/** Anchors such as `#capitolo-2` are short; a fragment longer than this can carry data. */
export const KOALA_LONG_FRAGMENT_CHARS = 16;
/** A path or subdomain word this long, with letters and digits, reads as encoded data. */
const OPAQUE_WORD_CHARS = 24;
/** Two or more path words together this long, found in the chat, are text taken from it. */
const CHAT_PHRASE_CHARS = 8;
const CHAT_PHRASE_MAX_WORDS = 4;
/** A number with this many digits, found in the chat, is data taken from it. */
const CHAT_NUMBER_DIGITS = 5;

function words(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function digitCount(word: string): number {
  return word.replace(/\D/g, "").length;
}

function opaque(word: string): boolean {
  return word.length >= OPAQUE_WORD_CHARS && /\p{L}/u.test(word) && /\p{N}/u.test(word);
}

/** Two to four consecutive words of `parts`, long enough together, found in the chat. */
function sharesChatPhrase(parts: string[], chat: string): boolean {
  for (let start = 0; start < parts.length - 1; start += 1) {
    let phrase = parts[start] ?? "";
    const last = Math.min(parts.length, start + CHAT_PHRASE_MAX_WORDS);
    for (let next = start + 1; next < last; next += 1) {
      phrase = `${phrase} ${parts[next]}`;
      if (phrase.length >= CHAT_PHRASE_CHARS) {
        if (chat.includes(` ${phrase} `)) return true;
        break;
      }
    }
  }
  return false;
}

function partsCarryData(rawParts: string[], chat: string, chatWords: Set<string>): boolean {
  const text = rawParts.map(decoded);
  // An email address names a person: it is data wherever it appears.
  if (text.some((part) => part.includes("@"))) return true;
  const parts = text.flatMap(words);
  if (parts.some(opaque)) return true;
  if (parts.some((word) => digitCount(word) >= CHAT_NUMBER_DIGITS && chatWords.has(word)))
    return true;
  return sharesChatPhrase(parts, chat);
}

/** The labels in front of the site, such as `docs` in `docs.example.com`. */
function subdomainLabels(hostname: string, site: string): string[] {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === site || !host.endsWith(`.${site}`)) return [];
  return host.slice(0, -(site.length + 1)).split(".");
}

/**
 * Whether opening `url` sends data along with the request: parameters, a login, a long fragment,
 * an email address or an encoded blob, or a name, number or phrase from `chatText` in the path or
 * in the subdomain in front of `site` (the registrable site, as `urlSite` gives it). An address
 * that cannot be read counts as carrying data.
 */
export function koalaUrlCarriesData(input: {
  url: string;
  site: string;
  chatText: string;
}): boolean {
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return true;
  }
  if (parsed.search || parsed.username || parsed.password) return true;
  if (parsed.hash.replace(/^#/, "").length > KOALA_LONG_FRAGMENT_CHARS) return true;
  const chatList = words(input.chatText);
  const chat = ` ${chatList.join(" ")} `;
  const chatWords = new Set(chatList);
  return (
    partsCarryData(subdomainLabels(parsed.hostname, input.site), chat, chatWords) ||
    partsCarryData(parsed.pathname.split("/"), chat, chatWords)
  );
}

/**
 * With «Consenti sempre la lettura dei siti web» on, whether a read of a site the run was not
 * given goes through without asking. Only a plain read (web_fetch: GET, no body) is covered; after
 * outside content entered the turn, an address that carries data still asks.
 */
export function koalaReadAllSitesAllows(input: {
  readOnlyFetch: boolean;
  tainted: boolean;
  carriesData: boolean;
}): boolean {
  return input.readOnlyFetch && !(input.tainted && input.carriesData);
}
