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
    "Nothing ran. The connected account this action would use cannot be named to the person. Use the tool of the account you want or that account's exact id; if two accounts share a name, ask the person to rename one in the settings; if it still fails, ask them to reconnect the app.",
  attachments:
    "Nothing ran. The person must see the name and size of every file that leaves, and one of these cannot be read. Give each file as the path of a file on your computer, or with its name and content, not as a link or a storage code.",
  held: "Nothing ran. A draft this action names is on a card that waits for the person's answer or is being sent, so it must stay as the card shows it. Wait for that card to end, or ask the person to refuse it, then try again.",
  draft:
    "Nothing ran. The draft and all its attachments could not be read from the app, or it has no recipient, so the person cannot be shown what would leave. Check the draft's id and recipients and send it again. If it still cannot be read, ask the person to send it in the app. Do not send its text as a new email: that loses its conversation and attachments.",
  replyGmail:
    "Nothing ran. This reply also sends what its code stands for, which the person cannot be shown. Reply with a draft: create it with GMAIL_CREATE_EMAIL_DRAFT, giving the thread_id, every recipient and no subject so that it stays in the conversation, then send it with GMAIL_SEND_DRAFT. Without those tools, ask the person to reply in the app.",
  replyOutlook:
    "Nothing ran. This reply also sends what its code stands for, which the person cannot be shown. Reply with a draft: create it with OUTLOOK_CREATE_DRAFT_REPLY, then send it with OUTLOOK_SEND_DRAFT. Without those tools, ask the person to reply in the app.",
  reply:
    "Nothing ran. This reply also sends what its code stands for, which the person cannot be shown, and this app has no draft the server can read. Ask the person to reply in the app. A new email would leave the conversation: send one only if the person prefers that.",
  forwardOutlook:
    "Nothing ran. The email to forward could not be read whole, or the forward names no recipient, so the person cannot be shown what would leave. Check the message id and name every recipient, or create a draft with OUTLOOK_CREATE_FORWARD_DRAFT and send it with OUTLOOK_SEND_DRAFT. If it still cannot be read, ask the person to forward it in the app.",
  forward:
    "Nothing ran. The email to forward could not be read whole, or the forward names no recipient, so the person cannot be shown what would leave. Check the message id and name every recipient. If it still cannot be read, ask the person to forward it in the app. A new email with the same text is not a forward: it loses the attachments.",
  email:
    "Nothing ran. The person must see who receives this email and what it says, and the request does not say both. Send it as a new email with its recipients, subject and text, without a template or another saved code.",
  code: "Nothing ran. This operation takes only a code, so the person cannot be shown who receives the email and what it says. Ask the person to finish the send in the app, and tell them what is ready there.",
} as const;
export type Unshowable = keyof typeof UNSHOWABLE;

/** What the bot reads when what the person approved is not what would leave. */
export const CHANGED =
  "This action did not run. What it would send, a file or the connected account changed after the card was shown, could no longer be read, or was missing from an older card. Ask again to show it as it is now.";

/** Why an action of a group did not run when an earlier one stopped. */
export const NOT_REACHED =
  "This action did not run: an earlier one in the group did not finish. If it is still wanted, ask for it again.";

/** Why a group stopped when the service itself said that an action failed. */
export const REFUSED = "The service answered that this action failed.";

/** Why a group stopped when nobody can say whether an action was done. */
export const UNCERTAIN =
  "This action left, but nothing says for sure whether it was done. Check it in the app before asking for it again.";

/** What the bot reads of a group that was cut short, with how far each action got. */
export const INTERRUPTED =
  "This group was interrupted. The results say how far each action got, in the order of the group. Do not repeat the ones done. Check an uncertain one in the app first. The ones not started did not run.";
