type Page = {
  next_page_uri?: string | null;
  incoming_phone_numbers: { sid: string; phone_number: string; friendly_name?: string | null }[];
};

/**
 * The numbers with exactly this name, from every page of the account's list. A page that cannot be
 * read fails the whole answer: part of a list would look as if a number had never been bought.
 */
export async function numbersOnEveryPage(
  name: string,
  first: string,
  read: (page: string) => Promise<Page>,
) {
  const found: { externalId: string; number: string }[] = [];
  const seen = new Set<string>();
  for (let page: string | undefined = first; page; ) {
    if (seen.has(page)) throw new Error("Telephony provider repeated a page of its numbers");
    seen.add(page);
    const { next_page_uri: next, incoming_phone_numbers: owned } = await read(page);
    for (const number of owned)
      if (number.friendly_name === name)
        found.push({ externalId: number.sid, number: number.phone_number });
    page = next ? pageIn(next) : undefined;
  }
  return found;
}

/** Only the list itself is followed, whatever address the answer gives. */
function pageIn(uri: string) {
  const { pathname, search } = new URL(uri, "https://api.twilio.com");
  const list = "IncomingPhoneNumbers.json";
  if (!pathname.endsWith(`/${list}`) || !search)
    throw new Error("Telephony provider returned an unexpected page of its numbers");
  return `${list}${search}`;
}
