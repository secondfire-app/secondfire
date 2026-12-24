import { t } from "@lingui/core/macro";

/** Memory settings the server sends in English and the shared form does not translate. */
export function secondfireMemoryFieldText(text: string): string | undefined {
  switch (text) {
    case "Send new durable notes for search":
      return t`Send new durable notes for search`;
    case "The provider keeps copies even after you edit or delete notes in Secondfire.":
      return t`The provider keeps copies even after you edit or delete notes in Secondfire.`;
  }
}
