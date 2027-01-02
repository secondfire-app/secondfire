# Mandatory confirmations

On every Secondfire installation (`SECONDFIRE_PILOT=1`) some actions need a person's yes each time, whether Pilot is on or off. This page covers the product's own tools and connections. Replies with Telegram Business files still ask without the variable.

## The actions

Built-in tools, by name (`freefallOnceOnly`): `send_email`, `reply_business_chat`, `send_mac_message`, `paid_request`, `secret_request`, `forget_secret`, `delete_email`, `delete_shared_memory`, `forget_memory`, `skill_delete`, `remove_mcp_server`.

Three of them also exist in connected apps, under names the app chooses: sending mail, deleting mail and paying. The other eight act on the product's own secrets, memories, skills and servers, on the Messages app of a paired Mac, or on a customer's chat in Telegram Business, so no connection is checked for them.

A Telegram Business reply asks every time, including a reply that is only files. The card and the owner's 1:1 notice name the recipient and each file's name, type, and size. The server refuses a reply with files if those details cannot be shown. It records each file's content fingerprint when it asks and verifies the bytes before sending. A changed file needs a fresh yes. A reserved file stays in the company even if it comes from another chat in the same Space. The server checks its source and level before asking and again before sending. A no, an expiry, a later pass of the send queue, or an Always allow rule does not send the files. Email and other connectors still show their file arguments on the full card.

### In an app the product knows

`KNOWN_APPS` lists these apps:

- **Mail:** Gmail, Outlook, Fastmail, Zoho Mail, Inbox Zero, Resend, SendGrid, Mailgun, Postmark, Mailchimp, Klaviyo.
- **Payments:** Stripe, PayPal, Square, Shopify.

For these apps **everything asks**, with two exceptions:

- **Listed reads** (`app-reads.ts`). A name passes only when it is a reading verb and one object that the app's public API reads, such as `list_invoices`, or one of a few full names. A tool that runs a query, a document or a request written by the bot is not a read, unless its provider promises to refuse writes. Shopify's `graph_ql_read_query` passes and its `graph_ql_query` asks.
- **A short list of small changes** (`app-changes.ts`), below. Each one has a link to the provider's page and the only parameters it may carry. Another parameter, a value of another type, or arguments the server cannot read all ask.

An operation the lists do not name asks, even when the connection declares it a read. The operations that send, delete or pay (`secondfire-app-operations.ts`) stay listed so that the card can say what it is about. They come first, so no other list can let them pass.

| App        | Small changes that ask nothing more than before                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gmail      | Create a draft; star, mark as read or important, archive, add or remove a label by its id; create a label                      |
| Outlook    | Create a draft, a draft reply or a draft forward; mark as unread, flag, set categories or importance; move to archive or inbox |
| Zoho Mail  | Create a draft; mark as read or unread, flag, add or remove labels                                                             |
| Inbox Zero | Create a draft                                                                                                                 |

The other mail apps and all the payment apps have none.

Capital letters, separators and the app's own name as a prefix make no difference: `GMAIL_SEND_EMAIL`, `gmail-send-email` and `email.send` are the same operation. To find a send, a deletion or a payment the server also ignores the order of the words and plurals. To let an operation pass it compares the words in their order, so an unusual spelling can only ask more.

### In any other app

There is no list, so only the name can tell:

- **Sends mail:** it says send, and mail or email, or it says reply or forward, and mail or email, and not draft. A name such as `send_email_draft` counts.
- **Deletes mail:** it says delete, trash, destroy or purge, and mail or email, and does not name something else, such as a label, a template or a draft.
- **Pays:** the operation, or the last step of its path, begins with pay, buy, purchase, charge or refund.
- A name that begins as a read, such as `get` or `search`, does not count, unless it joins two steps, as in `find_and_send_email`.

### Which app it is

The app comes from the connection the server resolved, or from the action's path. For an MCP server it comes from its address, when that address is in the product's catalog, or from the server name inside the tool's name (`mcp__gmail__…`). A tool that the server itself describes as sending an email always counts, whatever its name.

## What the card shows

The card shows the arguments the bot sent and what the server adds about the account and the email. When the server knows that something is missing, it refuses and nobody is asked:

- **The account.** The card names the connected account the action uses, as its owner named it in the settings. In a group each action has its own. When the server knows of no connected account, the card carries none.
- **An email named only by its code.** The server reads it with the same account and shows recipients, subject, text and attachments. It can do so for sending a draft and forwarding a message with Gmail and Outlook through Composio.
- **The attachments** of an email, by name and size, inline ones too. A file of the bot's computer is read, and one that travels inside the arguments is measured. For Outlook the server asks for the separate list of attachments.
- The card of a group names every action, each with its own arguments: recipients, subject, amount, what is deleted.
- When it does not fit in the card, only the text of a message is shortened, and the card says how many characters of how many it shows. Recipients, subjects, amounts and identifiers are never cut.
- Web and desktop show the whole card above its buttons, without **Show all**. Only in the layout of a single email can a long text open with **Show more**.

The server refuses the request before asking, and tells the bot how to send it again, when:

- the rest still does not fit in the card, 4,000 characters for a connected app. The bot is told to split it;
- an entry of a group does not name its action;
- an entry of a group runs another group;
- the arguments cannot be read, or an email arrives as one encoded block that hides its recipients;
- a group carries a field beside its actions, their arguments and their account that the server does not know;
- an account is chosen and the server cannot name it or pin it to one reference of the provider, or two accounts of the app have the same name;
- a file cannot be read, or is only a link or a storage code, or the list of attachments is not whole;
- an email is sent and the card could not say who receives it and what it says. This includes a campaign or an invoice sent by its id;
- a draft it names is on another card, as below.

A connection that checks the path of each action also refuses a group when it cannot verify one of them.

### Replies, forwards and new emails

They are not the same thing, so the refusal names the way that fits:

| The bot wants to                 | The way                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reply in a conversation          | Create the draft in the conversation, then send the draft. Gmail: `GMAIL_CREATE_EMAIL_DRAFT` with the thread and no subject. Outlook: `OUTLOOK_CREATE_DRAFT_REPLY`. Creating it asks nothing |
| Forward an email                 | Forward it by its code: the card shows the original with its attachments. With Outlook a draft forward works too                                                                             |
| Write a new email                | Send it with recipients, subject and text                                                                                                                                                    |
| Send what only a code stands for | The person finishes it in the app                                                                                                                                                            |

A reply sent directly by a code is refused, because the card could not show the conversation it quotes. For an app without drafts the server can read, the person replies in the app.

Outside these cases the card shows an identifier as it is, for example the code of a message to delete.

## What leaves is what the card showed

For an action of a connected app the card keeps one fingerprint for each action. It covers everything that decides the effect: the operation, its arguments, the account with the reference the connector uses, the email a code stands for and the attachments. For a file of the bot's computer it covers the bytes.

The connector itself asks for the check, after everything it prepares and right before each remote call (`confirmCall`). The server computes the fingerprint again from what is about to leave: the account the connector chose, the bytes it read, and the draft read again at that moment. If it differs or cannot be computed, that action does not run and the bot is told to ask again.

A connector that uploads files asks for the same check once more, before the first byte goes to the provider's storage: it reads every file, the server compares them, and only then those very bytes are uploaded (`uploadChecked`). A file that changed never leaves the server. Only Composio uploads files. Pipedream, DigitalOcean, MCP servers and installed sources send the arguments in the call itself; what they do before it (a sign-in token, opening the session, finding the endpoint, reading the description of an operation) carries none of the action's content.

- **A group leaves one action at a time**, each with its own check. The next one leaves only when the one before succeeded for sure, as below. What already left stays sent.
- **A draft on a card stays as it is.** While its card waits or its send runs, a bot's connected tools cannot change, send or delete that draft, nor delete its conversation. They can read it. This compares the codes in the arguments and the account, for the cards of the same person in the same Space. The same code in another account of the same connector is another draft. An account that is unknown, or behind another connector, counts as the same mailbox. The person, or another program, can still change it in the app: then nothing is sent.
- **An email corrected in Home** gets a new fingerprint, from the corrected text, when the correction is saved. It is saved only while everything else is what the first card showed.
- **An editable card** compares the fields the person can edit with the answer they gave, and everything else with the fingerprint.

### How far a group got

One function decides whether an action succeeded (`outcomeOf`). The answer to the bot gives each action a `status`:

| Status        | What it means                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `done`        | The service said that it succeeded                                                                                   |
| `not_started` | It never left: the check stopped it, the connector could not prepare it, or an earlier one stopped the group         |
| `refused`     | The service said that it failed                                                                                      |
| `uncertain`   | It left, but the answer was lost, says no outcome, has an unknown form, contradicts itself or is a 408 or a 5xx code |

Only these tools run groups, and each states an outcome:

| Tool                                                   | How it says that an action succeeded                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Composio session, `COMPOSIO_MULTI_EXECUTE_TOOL`        | `successful: true` on the one result, or `success_count: 1` and `error_count: 0`; and a call that is `completed`       |
| The same, for an action the connector runs by its name | The call is `completed`, without an error. The answer holds only data, so its missing outcome stops nothing            |
| The same tool on a Composio MCP server                 | The same fields, inside the MCP answer                                                                                 |
| Executor, `call`                                       | `ok: true` on the one result of a `completed` execution. An answer that waits for Executor's own approval is uncertain |

Pipedream, DigitalOcean, API and GraphQL sources and the other MCP tools run one action for each call, so there is nothing after it to stop.

Before each action leaves, the server saves how far the group got on the effect of the call. A run that finds the group cut short reads from there which actions were done, which one is uncertain and which never started.

Accepted limits:

- **The form of a value.** The order of the fields does not change a fingerprint. The order of a list, a default value written out, and the same date or address in another spelling do. When a service returns the same attachments in another order, the action stops and the bot asks again.
- **A failure without a code.** When a service says that an action failed and gives no reason, such as a timeout of its own, it counts as refused.
- **The instant between the last check and the call.** Neither the connector's send-draft operations nor the Gmail and Outlook services take a condition on the draft's version. A change made in the app in that instant leaves with the draft. Sending a rebuilt message instead would lose the conversation and the attachments.
- **What the provider adds by itself**, such as the signature of the account.
- **A server that stops a tool to ask the person something** runs the check again when it resumes, on what is there then. What such a server does on its own side is not seen.

## Where it applies

Chats, group chats, routines and other unattended work use the same gate. **Never ask**, an **Always allow** rule and automatic review do not skip it. The card offers no permanent yes. A routine's own check and a page's data source run without a card, so with a known app they can use only its listed reads.

For an MCP server known only by its address, settings see the tool's name alone and may still store an **Always allow**. The gate ignores it.

## Cards from an older version

New approval cards carry a mark (`secondfireGate`). A card without it was made by an older version, which could offer **Always allow** without knowing what the app's action does. After the update:

- For a built-in tool of this page a permanent answer is refused. **Allow once** still works.
- For an action of a connected app that needs a mandatory confirmation, the card did not keep what the action would do. The answer is accepted but **nothing leaves**: the bot has to ask again, with a new card. This holds for drafts and for direct sends.
- For the other actions of connected apps the card works as before.
- For any action of a connected app, alone or in a group, a permanent answer saves no rule.
- For a request to a site, a shell command and the product's other tools it works as before: these are not app actions.

No migration is needed.

## Unattended work

- **The card** says what the work is waiting for and until what time, in the person's time zone, or in UTC when it is unknown. After that time the action is refused.
- **The notification** says the same, if the person's notification settings let it through. When the chat's data is restricted it only invites the person to open the chat.
- **The wait** is about 30 minutes: 30, rounded up to the next whole minute, unless the installation sets `UNATTENDED_APPROVAL_EXPIRE_AFTER_MS`. Pilot's proposals for the computer have their own, shorter wait, also in a chat. Any other card in a normal chat has no deadline, so it carries no such line.
- **One time.** It is decided once, when the card is made. The card, the notification, the job that closes the card and the server that takes the answer all use it.
- **After the deadline** the server refuses a yes, even when the job that closes the card has not run yet. A no is still taken: it only stops what is already over.
- **A card of an older version** does not carry its time. The server counts the wait from the moment the card was posted. The job already scheduled for it can close it a moment earlier or later.

## What the server does not recognize

These are accepted limits. The ordinary approval settings still apply, and a saved permission or **Never ask** can let them run without a card:

- Apps outside the list whose operation names do not say what they do, such as `run` or `execute_action`, or say it in another language. This includes automation services that send mail or pay for someone else.
- Generic API calls outside the known apps. The server judges the operation, not the request inside it.
- Code and shell commands, including an app provider's remote workbench, that reach a mail or payment service themselves.
- Messages in chat apps, and text messages, calendar invitations and payment links from apps outside the list. They are not among the listed actions. A file on a Telegram Business reply is not in this list: it waits for the yes above.
- What an app does later by itself, such as an automation that writes to a person just added to a list.
- A click in a browser or on a computer screen. Pilot has its own rules for those.

**Always ask** on a connection covers the calls that follow that connection's settings. It does not control code the bot writes.

## What asks more than before

Choosing few exceptions has a cost. With a known app these ask each time, and an **Always allow** no longer covers them:

- creating or moving an Outlook calendar event, or adding a contact;
- updating a Stripe customer, creating a PayPal or Stripe invoice, editing a Shopify product;
- preparing a newsletter, a template or a contact list in Mailchimp, Klaviyo or SendGrid;
- marking an Outlook email as read, because it can send the sender a receipt;
- changing a draft that exists, or moving an email to a folder of one's own;
- a read with an unusual name, or a new one nobody listed.

## Add an app or an operation

1. Put the app, its other names and the operations that send, delete or pay in `packages/core/src/computers/secondfire-app-operations.ts`.
2. Put the objects it lets a tool read in `app-reads.ts`, in `packages/adapters/src/runs/tools/freefall/`. Take them from the app's public reference.
3. Add a small change to `app-changes.ts` only when people use it often and the provider's page shows that it sends, deletes, pays and shares nothing. Link the page and list the parameters it may carry. For an app that moves money, add none. When in doubt leave it out: it asks.
4. Add the everyday uses, written by hand, to `app-operations.test.ts`. Its invented names must keep asking.

A new connector awaits `context.confirmCall` right before each remote call, with the reference of the account it uses, and lists in `localFiles` the computer files it would send. If it uploads them before the call, it does so through `uploadChecked`. If one of its tools runs a group, add the form of its answer to `group-outcome.ts`: an unknown one stops every group after its first action. Add it to `secondfire-confirm-call.test.ts`.

## Tests

`pnpm exec vitest run packages/core/src/computers/secondfire-mandatory-actions.test.ts packages/adapters/src/runs/tools/freefall packages/adapters/src/runs/executor/executor-readonly-approval.test.ts packages/adapters/src/approvals packages/adapters/src/integrations/secondfire-confirm-call.test.ts apps/web/src/components/messages/secondfire-ask-detail.test.tsx` and `pnpm test:integration --spec=secondfire-freefall-rules`.
