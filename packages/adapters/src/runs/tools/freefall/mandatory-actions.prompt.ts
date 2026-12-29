/** What the bot reads when a card could not show everything the person would agree to. */
export const UNSHOWABLE = {
  unnamed:
    "Nothing ran. An entry of this group does not name an action, so nobody can be asked about the group. Name one action in every entry and send the group again.",
  nested:
    "Nothing ran. This group runs another group, so nobody can be asked about it. Call each action directly, in smaller requests.",
  unreadable:
    "Nothing ran. The arguments of an action that needs the person's yes cannot be shown to them. Send them as a plain object with separate fields, for an email its recipients, subject and text.",
  large:
    "Nothing ran. This request needs the person's yes and is too large to show them whole. Split it into smaller requests with fewer actions, recipients or items each.",
} as const;
export type Unshowable = keyof typeof UNSHOWABLE;
