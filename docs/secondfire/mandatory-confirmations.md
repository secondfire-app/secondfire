# Mandatory confirmations

On every Secondfire installation (`SECONDFIRE_PILOT=1`) some actions need a person's yes each time, whether Pilot is on or off. This page says how the server recognizes them, and what it cannot recognize.

## The actions

Built-in tools, by name (`freefallOnceOnly`): `send_email`, `send_mac_message`, `paid_request`, `secret_request`, `forget_secret`, `delete_email`, `delete_shared_memory`, `forget_memory`, `skill_delete`, `remove_mcp_server`.

Three of them also exist in connected apps, under names the app chooses. `mandatoryAppAction` recognizes them there. The other seven act on the product's own secrets, memories, skills and servers, so no app has them.

| Action      | In an app the product knows                                                                                                        | In any other app                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Send mail   | A mail app and a verb: send, reply, forward                                                                                        | The name says send, reply or forward, and mail or email   |
| Delete mail | A mail app and delete, trash, destroy or purge of a message, conversation or email                                                 | The name says one of those verbs, and mail or email       |
| Pay         | A payment app and pay, buy, purchase, charge, refund, capture or payout, or a verb that starts a payment, transfer or subscription | The name begins with pay, buy, purchase, charge or refund |

- **Mail apps:** Gmail, Outlook, Fastmail, Zoho Mail, Resend, SendGrid, Mailgun, Postmark, Mailchimp, Klaviyo, Inbox Zero.
- **Payment apps:** the apps in `PURCHASE_CONNECTOR_SLUGS`.
- **Which app it is** comes from the connection the server resolved, or from the action's path. For an MCP server it comes from its address, when that address is in the product's catalog, or else from the server name inside the tool's name (`mcp__gmail__…`).
- A tool the server itself describes as sending an email always counts, whatever its name.

Reading, searching, listing, drafts, labels, filters, templates and payment links stay as they were.

## Groups of actions

A group asks when any action in it is one of these. One card covers the whole group. When an entry names no action, the server cannot tell what it hides, so the group asks too.

## Where it applies

Chats, group chats, routines and other unattended work use the same gate. **Never ask**, an **Always allow** rule and automatic review do not skip it. The card offers no permanent yes. If someone answers an older card with one, only that call runs and no rule is saved. A routine's own check and a page's data source run without a card, so they cannot use these actions.

For an MCP server known only by its address, settings see the tool's name alone and may still store an **Always allow**. The gate ignores it.

## Routines

The card says what the work is waiting for, and that the action is refused if nobody answers in time. The notification says the same, unless the chat's data is restricted: then it only invites the person to open the chat. The wait is 30 minutes unless the installation sets `UNATTENDED_APPROVAL_EXPIRE_AFTER_MS`. A card in a normal chat has no deadline, so it carries no such line.

## What the server does not recognize

The ordinary approval settings still apply to all of these, and a saved permission or **Never ask** can let them run without a card:

- MCP servers and installed APIs outside the catalog whose tool names do not say what they do, such as `run` or `execute_action`, or say it in another language.
- Tools that take any request as an argument, such as a generic API call. The server judges the action, not its arguments.
- Code and shell commands, including an app provider's remote workbench, that reach a mail or payment service themselves.
- Moving mail to the trash by changing its label or folder.
- Messages in chat apps, calendar invitations and payment links. They are not among the ten actions.
- A click in a browser or on a computer screen. Pilot has its own rules for those.

To cover another app, add its slug to `MAIL_APPS` or `PURCHASE_CONNECTOR_SLUGS`, with a test.

## Tests

`pnpm exec vitest run packages/core/src/computers/secondfire-mandatory-actions.test.ts packages/adapters/src/runs/tools/freefall/mandatory-actions.test.ts packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` and `pnpm test:integration --spec=secondfire-freefall-rules`.
