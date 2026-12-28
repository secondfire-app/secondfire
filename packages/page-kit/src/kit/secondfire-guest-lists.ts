import { GUEST_PAGE_LISTS_REFUSAL } from "@secondfire/contracts";
import type { PageCollection } from "./collection.js";

const NOTES: Record<string, string> = {
  it: "Gli ospiti non vedono gli elenchi in questa pagina.",
  en: "Guests can't see lists on this page.",
};

/** What a guest reads where a list would be, or undefined for anyone else. */
export function guestListNote(list: PageCollection, locale: string): string | undefined {
  if (list.error !== GUEST_PAGE_LISTS_REFUSAL) return undefined;
  return NOTES[locale] ?? NOTES.en;
}
