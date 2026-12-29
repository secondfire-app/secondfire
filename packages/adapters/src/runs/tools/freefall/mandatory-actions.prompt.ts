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
  fields:
    "Nothing ran. This group carries fields beside its actions, their arguments and their account, which the person cannot be shown. Remove them and send the group again.",
  account:
    "Nothing ran. The connected account this action would use cannot be named to the person. Use the tool of the account you want or that account's exact id; if two accounts share a name, ask the person to rename one in the settings.",
  email:
    "Nothing ran. The person must see who receives this email and what it says, and neither is in the request nor can be read from the app. Send it with its recipients, subject and text; for a reply or a forward, save it as a draft and send that draft.",
} as const;

/** What the bot reads when what the person approved is no longer what would run. */
export const CHANGED =
  "Nothing ran. After the person said yes, the email or the connected account changed or could no longer be read. Ask again to show it as it is now.";
export type Unshowable = keyof typeof UNSHOWABLE;
