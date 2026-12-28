# Chat send queue, version 2

Design note for the `chat-send-queue` feature in [MAP.md](MAP.md#chat-send-queue--queued-chat-messages). Version 1 kept the queue in the browser tab that wrote it. Version 2 keeps it on the server, modelled on the queue of the Orca desktop chat.

## What the person sees

- While the bot is idle, a message goes at once, as in the original. While the bot asks the person something, a new message goes at once too, as the answer. A group message that names only people goes at once as well: it starts no turn, so it has none to wait for.
- While the bot works, the message waits as a card above the composer. Every tab, the Mac app and, later, the phone show the same cards. They survive reloads and server restarts.
- A setting chooses what a plain send does while the bot works: queue (the default) or send to the bot now, into the running turn. Where Enter sends, Cmd/Ctrl+Enter does the other one; where the person turned "Enter to send" off, Cmd/Ctrl+Enter is the send itself and follows the setting. A message with a reply, quotes, an open page, a skill, or a group or routine mention goes as in the original, and still clears a pause.
- A send, or any change to the queue, is refused (`CHAT_MOVED`) when the chat the client shows is no longer the bot's chat for the person, so words written in a private chat never go to a shared one, and Clear never empties a queue the person did not see.
- When the turn ends, the queue sends its first card. That send starts a turn; when that turn ends, the next card goes. Each card waits for the turn before it.
- Each card offers Edit, Send now and Delete, and can be dragged to a new place. The header offers Send all (only while the bot is idle) and Clear.
- The queue pauses:
  - while the bot asks the person something (a question, an approval, a takeover): nothing goes on its own, and Send now is refused with an Italian message;
  - after Stop or a failed turn: until Resume, or until a new message the person writes lands in that chat. A message the server refuses, one that goes to another chat and work a program key starts leave the pause; when the turn the new message starts stops or fails, the queue pauses again;
  - at a card being edited: until the edit is saved or cancelled. Opening another chat cancels the edit; a closed tab's edit stops holding the queue after 10 minutes;
  - at a card that could not be sent: the card stays, held, with the reason.
- Files are uploaded when the card is queued, and pass the checks the chat's own send makes. The card keeps the uploaded file references, so a reload never asks for the files again. Editing may empty the caption of a card with files. A file deleted while its card waits, even after the send took the card, holds the card, with the reason worded in the person's language (`CHAT_QUEUE_FILE_UNAVAILABLE`): a refused send checks the card's files again.
- Clearing the chat drops every card queued in it, and a card already on its way is not written into the cleared chat.
- The first version kept the queue in the tab's session storage. Version 2 preserves those keys under the new prefix without replaying them. The server is authoritative. Conflicting snapshots remain untouched.

## Data model

Two tables in `packages/secondfire/migrations/20270130250000_koala_chat_send_queue`, with row-level security like the other Secondfire tables.

`secondfire_chat_send_queue`, one row per card:

| Column                                     | Meaning                                                                                                                                                                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                       | Card id (uuid).                                                                                                                                                                                                                              |
| `space_id`, `thread_id`, `user_id`         | Where and whose. The queue is per chat thread and per sender.                                                                                                                                                                                |
| `bot_id` or `group_id`                     | The chat the card goes to (exactly one).                                                                                                                                                                                                     |
| `client_nonce`                             | The send's nonce. A retry of the same card replays the stored message and never stores it twice. Unique per thread and sender.                                                                                                               |
| `position`                                 | Order within the queue. Reordering rewrites the positions.                                                                                                                                                                                   |
| `body`                                     | Words and mention chips, as JSON, sealed with the space's content key like chat messages.                                                                                                                                                    |
| `artifact_ids`                             | The files already uploaded for the card.                                                                                                                                                                                                     |
| `state`                                    | `waiting`, `sending` (claimed by one send, with `sending_since`) or `held`.                                                                                                                                                                  |
| `claim`                                    | The token of the send that claimed the card, set only while `sending`. Only that send may remove the card or settle it after a failure.                                                                                                      |
| `hold_reason`, `hold_message`, `hold_code` | Why a held card did not go: `picture` (the model cannot see its pictures or, with a message, the server could not tell) or `refused` (the server refused it, with its message and stable code, which clients word in the person's language). |
| `edit_lease`, `edit_lease_until`           | An edit in progress somewhere. The automatic send stops at that card until the edit ends or the lease expires.                                                                                                                               |

`secondfire_chat_send_queue_marks`, one row per thread and sender: `resumed_at`, the last Resume, Send all or new message of the person in the thread, written in the transaction that stores the message. It clears a pause; a turn that ends after it pauses again.

Row security: a person reads and writes only their own rows, in the Space their session acts in, in a Space they can see and for a thread they can read. Guests follow the thread's own policy. A card's words never leave the row except through the person's own send.

Pause is derived, not stored: the queue is paused when the sender's latest run in the thread ended `failed` or `cancelled` after the first waiting card was queued and after `resumed_at`.

## States

```
          submit while busy
 composer ─────────────────▶ waiting ──drain/send now──▶ sending ──accepted──▶ (deleted)
                              ▲  │                          │
                    resume,   │  │ edit start               ├─ question waits ─▶ waiting (paused by the question)
                    edit end  │  ▼                          ├─ pictures ───────▶ held (picture)
                             waiting + edit lease           ├─ refused ────────▶ held (refused)
                                                            └─ server failure ─▶ as before the claim
```

The send removes its cards in the transaction that stores the message, after the thread's lock, matching each card by its claim's token: a message stored never leaves its cards behind, and a card cleared with the chat, deleted, edited or claimed again since refuses the send (`CHAT_QUEUE_GONE`). Johnny's own path for a chat he follows (`keepNativeJohnnyMessage`) does the same under the thread's lock. A card stuck in `sending` for two minutes (a server that stopped mid-send) goes back to `waiting` and loses its token: the old send, should it still arrive, stores nothing and changes nothing, even when the card is being edited or sent again. Saving an edit gives the card a new nonce: new words are a new send, never a replay of words an earlier attempt stored.

Every queue change, Resume included, takes the thread's lock before any card or Resume row, the order a send takes them in, with the same time budget for that wait (`THREAD_LOCK_TRANSACTION_OPTIONS`). A conflict PostgreSQL still reports (a deadlock, a failed serialization) runs the work again: the send through `threads.send`'s own retry, a queue change and Johnny's path through `withTransactionRetry`.

## When the queue sends

The server sends; the browser never does. `drain` runs under an advisory lock for the thread and sender:

1. No run in the thread is working (`queued`, `leased`, `running`).
2. No run of the sender waits on them (`waiting_input`, `waiting_takeover`).
3. The queue is not paused by a stopped or failed turn.
4. The first card is `waiting` and not held by an edit lease.

Then it marks the card `sending`, commits, and sends it through `threads.send` with the sender's own actor: the same checks as any send (model, teaching, Reserved levels, attachments), and `queued: { questionsOnScreen: [] }`, so a question that arrives meanwhile refuses the send instead of being answered by it.

`drain` runs after every queue change that can let a card go (submit, edit end, move, delete, clear, resume), and when a turn ends. Turn ends reach it two ways: the API process follows the thread's events while the sender has waiting cards and drains on `run.completed`, `run.failed` and `run.cancelled`, and on a message of the sender that starts no turn (a chat Johnny follows), which may have cleared a pause; and every open client of the sender asks for a drain when the chat it shows becomes idle, and re-reads the queue on reconnect and on focus. Both are safe together: the lock and the `sending` claim let only one send through.

## API

Secondfire HTTP routes under `/api/secondfire/chat-queue`, with the session cookie or the bearer token, so the Expo app can use them as they are. Schemas are in `packages/contracts/src/threads/secondfire-chat-send-queue-api.ts`.

- `GET ?botId=…` or `?groupId=…`: the cards, the pause and whether the bot is busy or asking.
- `POST /submit`: a plain composer send with already uploaded files. The server decides: it sends at once (the bot is idle and the queue is empty or stopped) and answers with the send receipt, or it queues and answers with the queue.
- `POST /action`, with the chat and the `expectedThreadId` the client shows, and one of: `drain`, `send-now`, `send-as-file`, `send-all`, `delete`, `clear`, `move`, `edit-start`, `edit-save`, `edit-cancel`, `resume`. `send-all` names the cards on screen; a card queued, sent or opened for editing elsewhere meanwhile refuses it. When the joined message is refused, each card keeps the state and hold it had.

The routes answer `Cache-Control: no-store`, trust the same origins as `/rpc/*`, and refuse a cookie read started by another site. Their own refusals carry `CHAT_QUEUE_INVALID`, `CHAT_QUEUE_NO_CHAT`, `CHAT_QUEUE_GONE` or `CHAT_QUEUE_FILE_UNAVAILABLE` (a queued file gone, or one this chat's sends may not carry), so the client words them.

Each change publishes the content-free `chatQueue` signal on the person's own scope; the Shell's one notification stream receives it and re-reads the queue of the chat on screen. The client keeps an answer (a queue, an edit's lease) only when it is for the thread its composer shows now: a late answer for a thread it left is dropped, and a lease it brings is let go with `edit-cancel`. An open editor whose card leaves the list on screen (cleared, taken elsewhere, or the bot's other thread arriving first) lets its lease go the same way.

The person's choice (queue or send now) is stored with the other Secondfire preferences (`secondfire_appearance.chat_send`).

## How it maps to Orca

| Orca                                                                                         | Secondfire                                                                                    |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `queued_messages` table per session in the desktop's SQLite journal                          | `secondfire_chat_send_queue` per thread and sender in Postgres, sealed like messages          |
| Host drains the queue at turn end, one card per turn (`journal-domain-submission-consume`)   | `drain` on the server, one card per turn                                                      |
| Input eligibility: no prompt pending, no blocked record (`journal-domain-input-eligibility`) | No working run, no question for the sender, not paused                                        |
| Edit lease (`journal_edit_leases`) stops automatic delivery at that card                     | `edit_lease` with expiry                                                                      |
| Pause after a failed or interrupted turn, cleared by Resume (`queued-message-pause`)         | Derived from the sender's latest run and `resumed_at`                                         |
| Held card with a reason; Send overrides the hold                                             | `held` with `picture` or `refused`; Send now overrides the hold                               |
| Send now steers into the running turn, or sends when idle                                    | `send-now` is a normal send: the original stores it and the running turn takes it as steering |
| Send all joins the cards into one message (`journal-domain-queue-batch`), only when idle     | `send-all`, only when idle                                                                    |
| `nativeChatQueueFollowUps` setting, alternate key                                            | `chat_send` preference, Cmd/Ctrl+Enter                                                        |
| Fingerprint and `consumed_as` make a consume idempotent                                      | The cards leave the queue in the transaction that stores their message                        |

## What differs from Orca

- No agent mail, commands, agent switches or automation cards: Secondfire's queue holds only the person's own messages.
- Editing changes the words only. Mention chips and files stay as queued; to change them, delete the card and write it again.
- A paused queue does not hold a new message: the new message goes at once and clears the pause, and the cards follow when its turn ends, or at once when it starts none. A `/submit` that sends at once while cards wait signals the change and drains after it; the message is already stored, so a failure there is only logged and the next trigger moves the cards.
- The API process follows a thread only while it has waiting cards. Stopping the server ends every follower; after a restart, the next client that shows the chat, or any queue action, starts the queue again.
- Mobile has the API but not the cards yet (see below).

## Mobile

The Expo app can use the same routes with its bearer token and the same `chatQueue` signal. Still missing in the app: the cards above the composer, the actions, the setting, and sending plain messages through `submit` while the bot works. Until then a message sent from the phone goes at once, as in the original, and the phone does not show the queue written elsewhere. A card queued on the computer still goes on its own when the turn ends.
