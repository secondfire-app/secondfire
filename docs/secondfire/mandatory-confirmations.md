# Mandatory confirmations

On every Secondfire installation (`SECONDFIRE_PILOT=1`) some actions need a person's yes each time, whether Pilot is on or off. This page says how the server recognizes them, and what it cannot recognize. It covers only what a bot does through the product's own tools and connections. Without the variable nothing here applies and the product behaves like the original.

## The actions

Built-in tools, by name (`freefallOnceOnly`): `send_email`, `send_mac_message`, `paid_request`, `secret_request`, `forget_secret`, `delete_email`, `delete_shared_memory`, `forget_memory`, `skill_delete`, `remove_mcp_server`.

Three of them also exist in connected apps, under names the app chooses: sending mail, deleting mail and paying. The other seven act on the product's own secrets, memories, skills and servers, or on the Messages app of a paired Mac, so no connection is checked for them.

### In an app the product knows

`KNOWN_APPS` lists these apps:

- **Mail:** Gmail, Outlook, Fastmail, Zoho Mail, Inbox Zero, Resend, SendGrid, Mailgun, Postmark, Mailchimp, Klaviyo.
- **Payments:** Stripe, PayPal, Square, Shopify.

For each of them the product keeps the names of its operations in four lists:

| List                                                    | What happens                                                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Sends mail, deletes mail, or pays, charges and refunds  | Always asks, even when the connection calls it a read                                                   |
| Changes labels or folders (`moves`)                     | Asks when the email goes to the trash, to spam or to a folder the server cannot tell from its id        |
| Reads and searches (`reads`)                            | Asks nothing more than before                                                                           |
| Harmless changes, such as drafts and labels (`changes`) | Asks nothing more than before, unless an argument such as `notify_customer` tells it to write to people |

**An operation in none of the lists asks**, unless the connection or the product's own catalog declares it a read. This is on purpose: an app can add an operation at any time. Changes that could send, delete or pay later are left out of the lists, so they ask: mail rules, forwarding, account and key settings, generic API calls, and orders or invoices whose effect depends on the account.

Names are compared as a set of words (`operationKey`). The order of the words, capital letters, separators, plurals and the app's own name as a prefix make no difference: `GMAIL_SEND_EMAIL`, `gmail-send-email` and `email.send` are the same operation.

### In any other app

There is no list, so only the name can tell:

- **Sends mail:** it says send, reply or forward, and mail or email. A draft does not count.
- **Deletes mail:** it says delete, trash, destroy or purge, and mail or email, and does not name something else, such as a label, a template or a draft.
- **Pays:** the operation, or the last step of its path, begins with pay, buy, purchase, charge or refund.
- A name that begins as a read, such as `get` or `search`, does not count, unless it joins two steps, as in `find_and_send_email`.

### Which app it is

The app comes from the connection the server resolved, or from the action's path. For an MCP server it comes from its address, when that address is in the product's catalog, or from the server name inside the tool's name (`mcp__gmail__…`). A tool that the server itself describes as sending an email always counts, whatever its name.

## What the card shows

The person sees everything the yes covers, or nobody is asked:

- The card of a group names every action, each with its own arguments: recipients, subject, amount, what is deleted.
- When it does not fit in the card, only the text of a message is shortened, and the card says how many characters of how many it shows. Recipients, subjects, amounts and identifiers are never cut.
- Web and desktop show the whole card above its buttons, without **Show all**. Only in the layout of a single email can a long text open with **Show more**.

The server refuses the request before asking, and tells the bot how to send it again, when:

- the rest still does not fit in the card, 4,000 characters for a connected app. The bot is told to split it;
- an entry of a group does not name its action;
- an entry of a group runs another group;
- the arguments cannot be read, or an email arrives as one encoded block that hides its recipients.

A connection that checks the path of each action also refuses a group when it cannot verify one of them.

The card shows the arguments the bot sent. When an operation takes only an identifier, such as `send_draft` or `delete_message`, the card shows that identifier and not the email behind it.

## Where it applies

Chats, group chats, routines and other unattended work use the same gate. **Never ask**, an **Always allow** rule and automatic review do not skip it. The card offers no permanent yes. A routine's own check and a page's data source run without a card, so they cannot use these actions, nor the unlisted operations of a known app.

For an MCP server known only by its address, settings see the tool's name alone and may still store an **Always allow**. The gate ignores it.

## Cards from an older version

New approval cards carry a mark (`secondfireGate`). A card without it was made by an older version, which could offer **Always allow** without knowing what the app's action does. After the update:

- For a built-in tool of this page a permanent answer is refused. **Allow once** still works.
- For any action of a connected app, alone or in a group, a permanent answer counts as one yes and saves no rule.
- For a request to a site, a shell command and the product's other tools it works as before: these are not app actions.

No migration is needed.

## Unattended work

- **The card** says what the work is waiting for, and that the action is refused if nobody answers in time.
- **The notification** says the same, if the person's notification settings let it through. When the chat's data is restricted it only invites the person to open the chat.
- **The wait** is 30 minutes unless the installation sets `UNATTENDED_APPROVAL_EXPIRE_AFTER_MS`. Pilot's proposals for the computer have their own, shorter wait, also in a chat. Any other card in a normal chat has no deadline, so it carries no such line.
- **After the deadline** the server refuses any answer, even when the job that closes the card has not run yet.

## What the server does not recognize

These are accepted limits. The ordinary approval settings still apply, and a saved permission or **Never ask** can let them run without a card:

- Apps outside the list whose operation names do not say what they do, such as `run` or `execute_action`, or say it in another language. This includes automation services that send mail or pay for someone else.
- Generic API calls outside the known apps. The server judges the operation, not the request inside it.
- Code and shell commands, including an app provider's remote workbench, that reach a mail or payment service themselves.
- Messages in chat apps, text messages from apps outside the list, calendar invitations and payment links. They are not among the ten actions.
- What an app does later by itself, such as an automation that writes to a person just added to a list.
- A click in a browser or on a computer screen. Pilot has its own rules for those.

**Always ask** on a connection covers the calls that follow that connection's settings. It does not control code the bot writes.

A known app can also ask more than needed: a new read that nobody declared, or a move to a folder the server knows only by its id.

## Add an app or an operation

1. Put the app, its other names and the operations that send, delete or pay in `packages/core/src/computers/secondfire-app-operations.ts`.
2. Put its reads and harmless changes in `safe-mail-operations.ts` or `safe-payment-operations.ts`, in `packages/adapters/src/runs/tools/freefall/`. Take the names from the app's public reference. When in doubt leave the operation out: it asks.
3. Run the tests. One of them reads every list, so a name in two lists fails.

## Tests

`pnpm exec vitest run packages/core/src/computers/secondfire-mandatory-actions.test.ts packages/adapters/src/runs/tools/freefall packages/adapters/src/runs/executor/executor-readonly-approval.test.ts apps/web/src/components/messages/secondfire-ask-detail.test.tsx` and `pnpm test:integration --spec=secondfire-freefall-rules`.
