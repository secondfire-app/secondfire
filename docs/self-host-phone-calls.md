# Phone calls

A bot can phone a business for its user, such as a bank's support line, and handle the call itself: it navigates the phone menu, waits on hold, talks to the person who answers and reports back. Every call needs the user's approval, each time. The call appears in the thread as a live card with its status and transcript. While the call runs, the user can message the AI on the call from the card, for example to answer its questions. When the call ends, the bot reads the result and continues in the thread.

The bot opens each call by saying it is an AI assistant calling on behalf of the user and that the call is transcribed. It only shares the facts the user approved with the call.

The spoken conversation uses the user's own voice connection, which must support realtime speech (OpenAI first). Calls to the user's number get a short spoken message and the line hangs up.

## Configure a deployment

Set the same telephony configuration on the API and worker.

| Setting                      | Value                                                                      |
| ---------------------------- | -------------------------------------------------------------------------- |
| `TELEPHONY_PROVIDER`         | Use `twilio` for Twilio. Leave empty to turn phone calls off.              |
| `TELEPHONY_ACCOUNT_ID`       | Twilio Account SID (`AC...`).                                              |
| `TELEPHONY_API_KEY`          | Twilio API Key SID (`SK...`).                                              |
| `TELEPHONY_API_SECRET`       | That API key's secret.                                                     |
| `TELEPHONY_WEBHOOK_SECRET`   | The account's Auth Token. Secondfire uses it to check Twilio's signatures. |
| `TELEPHONY_SPACE_IDS`        | Use `*` for every Space or list Space IDs. Leave empty for no access.      |
| `TELEPHONY_MAX_NUMBERS`      | Most numbers the deployment may own at once. Defaults to `50`.             |
| `TELEPHONY_DAILY_CALLS`      | Calls each user may place in any 24 hours. Defaults to `10`.               |
| `TELEPHONY_MAX_CALL_MINUTES` | Longest a call may last. Defaults to `60`.                                 |

Separate Space IDs with commas. App-wide access includes Spaces created after deployment.

Twilio must reach the API at a public HTTPS and WSS origin: the API's public address, or the public ingress address when one is set (see [Webhooks on a private network](./self-host-webhooks.md)). Secondfire gives Twilio these routes itself, so there is nothing to configure in the Twilio Console for them:

| Route                           | Used for                                                            |
| ------------------------------- | ------------------------------------------------------------------- |
| `POST /api/phone-calls/events`  | Call status updates. Rejected unless Twilio's signature checks out. |
| `POST /api/phone-calls/inbound` | Answers calls to the deployment's numbers.                          |
| `WS /api/phone-calls/media`     | The call's audio. Each call carries its own secret token.           |

### Set up Twilio

1. Create a Twilio account and upgrade it. Trial accounts can only call numbers you have verified.
2. Copy the Account SID and Auth Token from the Console.
3. Create a Standard API key and copy its SID and secret.
<!-- SECONDFIRE: phone-destinations -->
4. Under Voice geographic permissions, allow only the destinations needed and leave high-risk ranges off. By default the server retains US and Canadian dialing. Set `TELEPHONY_ALLOWED_COUNTRIES` on all servers to a comma-separated subset of `US,CA,IT` and restart. For Italy alone use `IT`. Italian numbers require `+39` and the initial zero for a landline. This does not change the originating number.

Secondfire buys each user a US number of their own when their first call is approved, and the operator's account pays for it: about $1.15 a month per number, plus Twilio's per-minute call charges. Release numbers you no longer need from the Twilio Console.

## Limits

- The deployment owns at most `TELEPHONY_MAX_NUMBERS` numbers. Once it reaches that, users without a number cannot place calls.
- Each user can place `TELEPHONY_DAILY_CALLS` calls in any 24 hours.
- Twilio hangs up any call after `TELEPHONY_MAX_CALL_MINUTES`, even if Secondfire has stopped.

Calls move to another API process when one restarts. With a single API process, a restart ends any live call.

These guard against a runaway bot, not against a determined user: deleting a chat also deletes its calls, so they no longer count toward the daily limit. For a hard spending ceiling, set usage triggers or a balance limit in your Twilio account.

## Privacy

Secondfire does not record call audio. Audio passes through the API to the user's voice connection while the call runs. The transcript is kept with the call and shown in its thread; the bot reads it when the call ends.

## Test without placing a real call

Set `TELEPHONY_PROVIDER=emulator` in a development process. The emulator buys numbers and answers calls in memory, and speaks the same media socket format as Twilio, so tests can play both ends of a call. It opens no media socket of its own, so no call agent speaks unless a test connects one. It refuses to start when `NODE_ENV=production`.

<!-- SECONDFIRE: phone-agent-voices -->
## Calls with an ElevenLabs voice

ElevenLabs carries live calls in the app only, unless the installation sets `SECONDFIRE_PHONE_AGENT_VOICES=1`. Without it nothing changes, and other voice providers are never affected.

To turn it on:

1. Update every API and every worker to this release, with the setting still off. An earlier API cannot carry these calls, and an earlier worker does not remove their agents.
2. Set `SECONDFIRE_PHONE_AGENT_VOICES=1` on every API and worker and restart them, in any order. A call is placed only while a running API says it offers these voices.

What it does:

- **Key.** The user's key needs access to voices and read and write access to ElevenAgents. The call keeps the connection it was prepared with, whatever is chosen in Settings while the phone rings.
- **Voice.** The call uses the bot's own voice, then the one chosen in Voice settings, then the first voice in the account. A bot's voice or a chosen voice that is no longer in the account stops the call before dialing, and the user reads which one. It is never replaced by another.
- **Zero retention.** Every call asks ElevenLabs for zero data retention with recording off, and for one language model with one backup, both on [ElevenLabs' list for zero retention](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm). It then reads the stored agent back. The call is not placed, and the user reads why, when the privacy settings differ or when the main model and the backup are not exactly the two asked for, in that order. A missing, empty or longer list of backups is refused too. No setting skips this.
- **Before dialing.** The agent is made and checked and the conversation's address is obtained before a line is bought or a phone rings. ElevenLabs can still refuse the conversation itself after the answer. The phone network then reads out a short apology and the call card says what happened.
- **Temporary agent.** ElevenLabs needs an agent in the account for each call. Secondfire makes it before dialing and removes it when the call ends. It holds the voice, the language and the call tools. The goal and the approved facts go only to the conversation. A durable job on the worker looks again until the agent is gone.
- **Agents left behind.** An agent is removed only by the id ElevenLabs gave and Secondfire saved, with the key it was made with. If that id was lost, or the key stopped working, nothing in the account is searched or removed. The user reads the agent's name and the time it was made in the chat the call was asked from, also when nobody was dialed, and deletes it by hand.
- **Disconnecting.** Disconnecting ElevenLabs, or giving it another key, first removes the agents made with the old key. It is refused while one of their calls is live. Those that cannot be removed are named, with their time, in the chat and in Voice settings. An account connected later is never searched.
- **Introduction.** The first sentence is fixed: that an AI is speaking, for whom, and that the call is transcribed. It counts as heard only when ElevenLabs has declared its sound complete ([`is_final`](https://elevenlabs.io/docs/eleven-agents/api-reference/eleven-agents/websocket) on its last part, or without it the [end of that same turn](https://elevenlabs.io/docs/eleven-agents/customization/events/client-events)), all of that sound went to the line, and the line has confirmed that very sound after the time it takes to play. Without any one of these it is said again, three times at most, and then the call closes. No question, proposal or tool gets through before. Whether it was heard is kept with the call, so another server that takes over knows. It is said again to whoever may answer next: after keys were pressed, after a hold, and when what is said shows that somebody else is there. After words such as "le passo il collega" or "hold the line" the voice stays silent until someone speaks, and that person hears it first. A new "Pronto?", "Ufficio, dica" or "Sono Luca" gets it at once. This is a fixed list of phrases in Italian and English, so a mistake repeats the introduction once. If the phone changes hands without a word, or the new person begins with an ordinary answer such as "yes, tell me", Secondfire cannot tell and does not repeat it. What the other person says meanwhile is transcribed and answered afterwards. Only Italian and English have this sentence, so calls in other languages are not placed.
- **Ending.** A call closes by itself when the introduction was not heard in full within 40 seconds, when the voice has not answered for 20 seconds after the other person's last finished sentence, or when nobody has spoken for 45 seconds. A silence that was agreed, such as "let me find my diary", a hold, or a question to the user, may last 2 minutes. Except on hold, the voice then asks whether they are still there and waits 15 seconds more. The call also closes when the connection to ElevenLabs drops. Closing depends on nothing that has to be read first: if the database does not answer, the line is hung up all the same.
- **Costs.** Conversation minutes, the language model and the phone line are charged separately.

To turn it off, or before going back to an earlier release:

1. Clear the setting on every API and worker and restart them. No new call can start. A call already placed goes on to its end.
2. Wait for the calls to end, and keep the workers of this release running until they have removed the agents. They do it with the setting off too. This query must return 0: `SELECT count(*) FROM secrets WHERE kind LIKE 'phone_agent:%';`
3. Check that the agents named in the chats were deleted by hand.

Only then install the earlier release. Its workers do not know the cleanup job and leave it in the queue, so agents that are still on record would stay in the account until this release runs again.

With the setting on, the logs carry `phone_call.timing` for every voice provider: `agent_ready`, `opened`, `first_sound`, `reply` (end of the other person's phrase to the first sound of the answer), `stop` (start of an interruption to the emptied line) and a `summary` for each call. They hold durations only.

<!-- SECONDFIRE: phone-callbacks -->
## Requested callbacks and number blocks

Leave `SECONDFIRE_PHONE_CALLBACKS` empty on the API and worker until the database migration and the new servers are in place. Set it to `1` on both to allow a one-time approved callback plan. Use a personal writable calendar and a bot with a chosen personal model connection. Its separate, tool-free review checks consent and spoken outcomes. A missing or slow review cannot authorize a booking. A withdrawal during creation can undo only the matching newly created event. If the result is uncertain, check the exact calendar and time before confirming. The server hides unresolved claims from offers. A confirmed claim relies on the calendar again after two minutes, so manual cancellations can reopen a slot.

To reconcile an uncertain claim, wait for the call and all provider requests to finish. Have the calendar owner check the event and the provider write history. Keep the claim if either is inconclusive. An authorized database operator can then match the ended call ID, calendar key and exact interval in `phone_callback_claims` in a transaction. Mark only that unresolved row confirmed by setting `confirmed_at` to the current time if the event exists, or remove only that unresolved row after verified absence. Never retry the original write. Communicate the verified result separately, as the original call report records what was known at hangup.

All outbound calls, including ordinary calls with plans disabled, accept stop requests. Only a connected personal model can check caller speech after hangup. Without one, including when using credits or an installation or organization model, only the voice agent’s explicit stop action can block a number. No review warning appears in that case. Only an explicit stop action or a clear final request blocks the number. If review is inconclusive, unavailable or times out, the owner sees a warning to read the transcript. A server handover defers review until the replacement finishes or the provider reports that the call ended before a replacement connected. Final review runs after the media socket closes. Only the call owner receives the call report. An attempt to call a blocked number shows the refusal even when the contact is private. Space transfers carry the keyed blocks, while unresolved future booking claims prevent transfer.

**Before rollback, disable outbound calls and drain active calls. Keep telephony disabled on older versions. They ignore number blocks even when requested callbacks are off.** Restore the current server and verify the blocks before resuming calls.

When Italy is enabled use international numbers with a leading plus sign. The San Marino range 0549 is excluded. Select US to retain supported North American toll-free numbers.

### Manage blocked numbers

Open **Space settings → Blocked numbers** on web, desktop or mobile. The link appears when calls are enabled for that Space or it has a block. Guests have no access. Space owners and admins see every block. Members see manual entries and requests from calls they placed. The server filters before decrypting names and numbers. Older requests without a call owner remain visible only to managers. The list excludes transcripts and author identities. Search appears at six entries. Only Space owners and Space admins can confirm changes. An organization role alone grants no edit rights.

Enter the country code with + or 00. You can block a valid international number even when calls to that country are disabled. Formatting variants share one block. A caller request takes precedence over a manual entry and can hide it from other members. Each new block has its own version. Confirming an older window cannot remove a replacement block. The audit trail records the actor, Space, time and origin of successful blocks and removals without storing contact details.

The migration adds a nullable call owner and a generated version. Leave both columns in place on rollback. The previous call service can still save blocks, which will lack attribution. Before unblocking, check whether the person agreed to receive calls again. Blocks apply at placement even for previously scheduled calls. They do not disconnect calls already in progress.

### Remove a number block from the command line

This is an operator command. Verify the request and its approver independently. A caller may have explicitly asked never to be called again. Check permission to resume calling before proceeding. The command checks that the approving user is a Space owner or administrator. It removes just the matching block in that Space. It does not place a call.

In a Bash shell with tracing disabled, substitute the Space and approving user IDs below. Enter one E.164 number including the plus sign at the hidden prompt. Keep the number out of command arguments, history, logs and environment variables.

```bash
(
  IFS= read -rs -p 'International number: ' private_number || exit 1
  builtin printf '%s\n' "$private_number" | docker compose exec -T api node dist/cli/admin.js phone unblock SPACE_ID USER_ID --confirm
)
```

The operator sees only whether a block was removed. Successful removal records the Space, approving user and time in the audit log. Neither the number nor its fingerprint is part of that event. Content re-encryption reseals the contact under the current Space key without changing the lookup fingerprint. The stored contact name and number are encrypted together with a Space key. Lookup uses a separate keyed fingerprint. The origin and creation time travel with the Space. Deleting the Space removes its blocks.
