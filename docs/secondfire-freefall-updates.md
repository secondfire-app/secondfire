# Freefall navigation pilot and upgrades

The [upstream release](https://github.com/walidboulanouar/freefall/releases/latest) supplies the Python server, Capturer, model client, planner loop, command queue and structured safety decisions. Keep those sources unchanged. The worker starts a fresh private session over a socket pair. The browser remains the only executor. The previous offline demonstration and personal computer flow remain separate.

## Isolated setup

Use the [dedicated computer enrollment](secondfire-freefall.md) with a test operator, an isolated worker and a test site. Build the computer, supervisor and Secondfire server image together. The computer image includes the navigation client and its dependencies. The generated server Dockerfile also stages the [worker bundle](../infra/sandboxes/computer/secondfire-freefall/worker.Dockerfile) under `/opt/secondfire-freefall` for Linux x64 and Arm64. It contains the private interpreter, verified dependencies and notices. Only the server worker starts the planner. The browser has no connection to the model.

Freefall uses the model that is driving the bot's turn, for planning and for its structured safety checks: the one the person chose, subscriptions included, or the backup or computer model that took over. The model must read images. A text-only model gets a clear refusal before anyone is asked to approve. Bots that run in an external command-line program, Claude Code included, cannot use Freefall: such a program keeps prompts and images in its own files. They get their own clear refusal, also before anyone is asked to approve and before the bridge opens.

### Model bridge

Freefall has no other way to reach a model, and `continuous.py` refuses to start without the bridge's token. For each session the worker opens an OpenAI-compatible address on its own loopback interface and gives Freefall that address and a random token. Both end with the session. Freefall never receives a key, a login or the provider's address. Every call goes through the bot's normal model path, so the grant, the chat rule, the data level and the Pilot choice are checked again each time and its usage is recorded once under the same run. Cropped screen images therefore go to the provider of the chosen model. Choose a provider whose retention terms suit that content.

- Requests without the token are refused before their body is read and do not count toward the session's limits. The bridge never drops a connection that has not yet shown whose it is, because it could carry one of Freefall's checks. Past 32 of them at once the session ends. Another program on the same machine can therefore stop Freefall, but never make it click.
- A session allows 128 calls (a [Pilot job](#pilot-work) 200 in all its sessions), 16 at a time, 8 MiB per call and 30 seconds per answer. The time runs from the arrival of the request and includes reading it and checking the permissions. Only inline images are accepted.
- Freefall replaces a safety check that failed, timed out or cannot be read with its own keyword guess, which may allow the click. The bridge therefore ends the session on any call without a complete, valid answer, before Freefall can act. The same goes for a check that Freefall itself gives up on. Only a plan it no longer needs may be dropped. `continuous.py` raises Freefall's own check limit to 40 seconds so that the bridge always decides first.
- The worker has the last word on a click. It passes on only a click for which the bridge saw the model's own yes to that exact command, and each yes counts once. A check that never reached the bridge therefore allows nothing.
- A subscription whose sign-in was withdrawn fails every later call. It never falls back to a key of the installation.
- Leaving an answer early, for example when it is too long, also stops the request at the provider.
- Logs hold only the outcome and duration of a call. Prompts, images, answers and the token stay out of logs and telemetry.
- When a backup or computer model takes over, the running session ends. The next one uses the new model.
- A session opens only for a run that began with Pilot, never for a guest, and only when the person who turned Pilot on accepted the service that receives this model's requests. The service is read again as each session opens, so a connection moved to another server gets no image until it is accepted. The bot's own conversation follows the same rule before each call to its main model or a backup. If Pilot is off for a run that began with it, or the consent cannot be read, the run stops there and calls no model. Turning Pilot off ends the session, even if it is turned on again at once.

A local model goes through the bridge too, and the images stay on the machine that serves it: the bridge runs inside the worker and calls only the bot's own endpoint. A local model that needs more than 30 seconds for one answer stops the route. Use a dedicated endpoint without prompt logging or cross-user history.

The saved login does not start Freefall. The single-button card and the desktop window start it without any model. Freefall then rates the button's label from its own word list, which misses common Italian words such as “Invia” or “Firma”. That rating never clicks and is not enough for a lasting permission. A card offers one only when the name is also harmless by Secondfire's own [closed list](secondfire/MAP.md#freefall-engine--official-freefall-sessions). Any other button asks again each time.

Add this field to one bot's entry in `SECONDFIRE_FREEFALL_TARGETS` on the API and worker.

```json
{
  "navigation": {
    "continuous": true,
    "path": "/review",
    "sections": [
      { "id": "Alpha", "label": "Alpha" },
      { "id": "Beta", "label": "Beta" },
      { "id": "Gamma", "label": "Gamma" }
    ]
  }
}
```

Omit `continuous` or set it to false to keep navigation restrictions and start a fresh Freefall session for each section. Omitting `navigation` returns to the previous enrollment behavior, including the separate login flow. Stop active runs before changing configuration. Do not mix worker versions.

Open the reviewed document manually at the assigned origin and exact `path` (default `/`). Use plain path segments without escapes, queries or fragments. Approve one to eight distinct menu entries by ID and exact label. The bot sees only their top-level references, roles and labels. It cannot request a different document or receive its contents. All other tools are denied before resolution, including catalog and direct connectors, sends, delegations, paid requests and commands. An unreadable assignment list stops all tool calls until corrected.

The document’s only `main[data-secondfire-company]` and visible `h1` identify the assigned company. Keep the header and menu fixed. Each requested link in the single `nav` must point to a unique same-page `section` by fragment. Its plain label must match the configured label and section's only `h2`. The [offline example](../packages/testkit/secondfire-navigation.mjs) covers a menu item, tab and link.

Ask for up to eight distinct visible sections in order. A snapshot provides top-level references. Freefall receives only crops of the requested controls and their enrolled labels. Each complete, safety-cleared element press must match the next requested reference. Secondfire rechecks the run, assignment, lease, grant, page and action before it scrolls the heading into view. It never clicks through to a site's handler. Arbitrary URLs, buttons, forms, keyboard input, downloads, coordinate clicks and unrelated computer tools are outside this mode. Stop, changes to the document, loss of focus, human input, expiry or an uncertain result end the route. A Secondfire approval pause closes the planner and drops the remaining commands. Only the displayed action can resume once. Check that the second of three sections needs approval after a grant is withdrawn. Confirm just that section, then repeat with Stop, expiry, a changed list and a same-origin redirect. No third section should open. A Freefall confirmation summary alone cannot prove the full command, so the client stops. Since 0.3.1 Freefall always asks before opening an entry whose name means signing in, signing or paying, such as “Acquisti”. The route stops there with or without `continuous`. Leave such entries out of `sections`.

This is a test of a controlled document. An arbitrary application can run its own code even on scroll. Do not infer read-only access from a label or use this as a write barrier for live business data. A real application requires an independently enforced read-only account, review of its navigation and an isolated trial. The document mode does not support generic scripted menus, frames or canvas controls.

## Pilot work

**Do not turn Pilot on for real sites yet.** Its browser runs in the bot's computer, next to the commands the bot runs. A command left behind there can reach that browser's control port, its screen and its cookies, and so use a site where someone is signed in without Pilot asking anybody. It can also end Pilot while a request is on hold, and Chromium then lets that request go. Until Pilot has a browser in a container of its own, use it only on invented pages.

In a private chat, a bot with Pilot on can do a whole job by itself in the browser of its own computer. The person says yes once to the job, then once more to each delicate action.

One yes covers normal gestures for ten minutes, on the one site the card names: clicking harmless controls, writing in ordinary fields, scrolling, moving. It covers that job only. Time spent waiting for an answer counts, and a card nobody answered in ten minutes gives nothing. It also ends with Stop, when Pilot is turned off, when an accepted receiver changes or when the computer restarts. It does not loosen the approvals of any other tool. A job makes at most 200 model calls. At the end the bot reads the page again and says what was done and what was not. Freefall may end a job on its own check of the screen, before its closing sentence, so the bot answers from the gestures that ran and from the page, never from that sentence alone.

Freefall proposes each gesture and rates it. Secondfire then judges it from what is really under it, read from the browser and not from the model:

- **Goes on alone.** Names made only of words in the closed list of harmless ones, links to another page of the same site when their name is in that list or is a usual part of a site (Contacts, Cart, Reports) and their address names no action, ordinary fields.
- **Asks for that one gesture.** Everything else. Names that send, publish, pay, order, sign, delete or sign in; anything that submits a form, Enter in a field included; names with an unknown word, on a link or a tick box too, letters that only look like others, or no readable name; icons, drawn areas, frames of other sites, frames drawn turned or scaled; a control inside another one that does something; links that run a script, download or leave the site.
- **Leaves it to the person.** Card, code and file fields, dialogs of the browser, and passwords other than [a saved login](#a-saved-login). There is no card for these. Pilot also stops when the front window is not the managed browser, or when a person touches the screen.

No attribute a page can choose, such as `aria-expanded`, `role` or `contenteditable`, makes a control ask less. When Freefall itself asks, for example because it reads «Acquisti» as a payment, the question goes to the person.

**One site.** The site is the exact address: scheme, name and port, where only `www.` and the step from http to https are the same site. When a redirect, a new tab, a script or a link brings another site to the front, Pilot stops and asks again with its name. Before that yes no picture, name or text of it leaves the computer. The yes adds the site and no time.

**What a gesture sends.** One rule for every tab, new or already open, however its page got there: from just before a gesture until the pages have been quiet for a moment, no form and no request that can change something (POST, PUT, PATCH, DELETE) leaves the browser unless a person said yes to that very action and it goes to a site shown on its card. A form that travels in an address counts as a form: a tab goes to an address with a question mark only when it is the address of the pressed link, because a script can put anything there or make the site do something. A frame inside a page may also load one that is not a form. Requests that only read go on. What is held never leaves the computer: tabs the gesture opened are closed, and [the page as well](#the-page-that-was-stopped). A card then shows what it tried to send, also when it only counts a visit for the site itself: nobody can tell that from a button that deletes with a number. [Two things](#what-is-stopped-without-a-question) are stopped without a question and named in the final report.

**A page that takes its time.** The page before stays until the site answers, and may send something only as it goes away. So Pilot goes on watching until every page on its way is there, or its site says that there is none. After ten seconds it stops the loading, so that nothing is sent later unseen. The site was already asked, so that outcome is uncertain and the job ends: Pilot never calls it done. It asks the whole browser, not only the open page: a frame of another site is let go before it sends its last request.

**A page that is slow to go away.** Before a step is called done, every page and frame in the browser must have said either that it is still there or, as the very last thing it does, that it is gone. One that says neither within three seconds may still send something, so the outcome is uncertain and the job ends. A page says that it is gone with a request that never leaves the browser and that the rules of the site do not touch, so no site ever sees it. Whoever begins to listen for the end of the page after Pilot does, hears nothing: no script of the page runs once it said so. Workers are waited for as well, and one whose page is gone for the two seconds in which Chromium ends it. The page's own scripts can neither read this nor say it for the page. One that hinders it only makes the outcome uncertain.

Before the gesture every tab, frame and worker of the bot's browser must confirm that it is watched. If one does not within four seconds, nothing is pressed, the job ends and the bot says why. The bot's browser starts without pages kept whole for the Back button and without `fetchLater`, with which a page leaves requests for after its end; in a browser that has it Pilot presses nothing. Then the browser's cache is emptied, because a page that was kept whole would wake up unwatched and send. Sites load their pictures and scripts again after a gesture, and nobody is signed out.

**One gesture, one yes.** A yes to one gesture that leads to another site lets that gesture reach it and nothing more: to go on working there Pilot asks for the site. A job can have ten sites.

**After a yes.** Window, address, element, names, picture, the form with its address, method and hidden fields, and the frames of other sites are compared again. If anything changed, nothing is pressed and Pilot asks again. When the outcome of a gesture is unknown, when only half of it reached the page, or when something left that could not be held, the job stops, nothing is repeated and the bot says so.

Freefall receives a picture of the page and the names of its visible controls. Fields for passwords and cards, editable frames and closed parts of the page are covered before the picture is taken. A field stays covered once it was a password or held a card number, also when the page shows it afterwards. Their contents are never read, nor told at the end.

### A saved login

When Pilot meets a password field it looks for a login in the vault. It uses one only when the person chose it for this bot in this space, it is the only one, and it was saved for exactly this address: scheme, name and port, read from the browser at the moment of the press. A site that looks the same, another port, a page without a lock or a frame never gets it. The rules of the vault for spaces, guests, chosen bots and «Block» stay as they are. Everything else about signing in, such as a one-time code or a check against robots, is for the person.

The card names the site and the login. «Always allow» exists here and nowhere else in Pilot: for that person, bot, site and login, in the person's own private chat. It ends when the login changes, when the person takes it back in the list of permissions, or when the login is set to ask each time.

**The page never holds the password.** Pilot writes two random marks in the fields and presses. The browser stops the request as it leaves, and only there, outside the page, the marks become the real name and password. That happens once, for a plain form or JSON sent with POST to that same address by the page itself. A mark that goes anywhere else stops everything. The answer is read before the page gets it: one that says the password back, or passes the request on to another address, is not shown. No picture is taken between the first mark and the end, and the fields are emptied. So a page that copies, shows or stores what is written gets only a mark. The password never reaches the model, a picture, the text read from the page, logs, errors or the history.

The yes, also «Always allow», is for that one request. Anything else that the site then wants to change, even on the same address, is stopped and named in the final report. If it needs a gesture, Pilot asks for that gesture.

Pilot signs in once on each site in a job. A refused login goes to the person.

### A draft, one yes, one send

When a press would send a form with words in it, the card shows all of it: each visible field with its label, whom it goes to, the whole text, the names and sizes of attached files, and what the page holds without showing it. Hidden values that can mean something, such as an address, an account number, an amount or words, are in full view. The others are in a list that opens: empty ones, single words and technical codes. Characters that nobody can see or that turn the text around are written out, such as `[U+202E]`, and so is a letter of another alphabet inside a Latin word or address. A text too long for a card is never sent by Pilot.

The card also says where it goes, with the whole path of the address. The yes is for that content. The form is read again before the press, and then the request itself is compared as it leaves. The rule is closed: a value may leave only when the card showed it. There is no list of suspicious things to look for. Everything else stops the send:

- **A plain form** leaves with the fields, address, method and format it had at the yes, hidden fields included. One field more, one less or another address, and it stays.
- **A request a script builds** may hold the values of the card. Any other value, in the body, the address or a header, stops it. When the whole message is there, a new card shows what is more, by name and value, and where it goes. So sites that send with a script need two yeses, and so does a button without any field, such as «Pay».
- **What cannot be read for certain** stays: the same JSON name twice, parts of a form written in an unusual way, packed or encrypted data.
- A number keeps its own name: an amount cannot take the place of another one. When a number or a date of the card travels under another name or in another form, the new card shows it as it leaves, and for a moment also what it is on the bot's computer.
- A text that an editor sends cut in paragraphs is the same text only when its pieces, in that order and at the same place of the request, are all of it, with none more, twice or missing. Styles and links in it are shown like any other value.

Every value is shown as it is, also a random code or the time. The card adds what it could make of it: «A technical code», «The time of the send», or the words it can read inside a longer or a signed one. Only two things are not written out:

- A value that goes by the name of a key, such as an `Authorization` header, `api_key` or `session_id`. It is shown only when all of it is an address, an amount, a phone number, a bank account or readable words, also when it was written with percent signs. Otherwise none of it is, so half a key never shows and no recipient disappears in silence: the card gives the name and the number of characters, and says that it looks like a key but that Pilot cannot be sure. Of a signed code the card shows what anybody can read in it, and never the signature. The mark by which a site knows its own form again, such as `csrf_token`, opens nothing and is shown like any other value.
- Empty values with an ordinary name, and the headers that the browser itself writes, when they look as it writes them.

Line ends, repeated spaces and markup that only gives the same words a form, such as `<p>` or `<b>`, do not count as a difference. Comments, scripts, styles and attributes do.

If the site answers that it does not take the message (400 to 499), Pilot does not say that it was sent. When the site sends the browser on after it took the message, only a good last answer from that same site counts. If the line breaks there, or it leads to another site or to a page with a password field in view, the outcome is uncertain. If the page wants to send something more once the message left, that is stopped and the outcome is uncertain, because the message may need both, and the first may only have been the draft. The bot and the history then say that a first request left and that the next one was stopped.

### The page that was stopped

A page can try again by itself, seconds after its request was stopped and with nobody watching. So Pilot closes it in that same step, before it lets go of it: the page, its frames, its workers, the tabs it just opened, and those that Chromium itself would wake up later. Its scripts are turned off first, so that it cannot open one more tab meanwhile. This is one rule for every gesture, also a scroll, a key that only moves, an approved send or a saved login, and for a request that is too large or cannot be read. When the approved send or the login itself went through, and only something else was stopped, Pilot then opens that address again and goes on. What each of them sends as it goes away is stopped as well, and Pilot waits until every one said that it is gone. When one does not say so in time, such as a frame of another site that Chromium cuts off after half a second, the outcome is uncertain. Nothing of it can send any more, whether the person says no, presses Stop or never answers. What was written on the page is lost, unless the site had saved it.

Before that Pilot keeps the one request that the card will show, exactly as it was stopped: method, address, headers and body, with the content of attached files. After the yes that request leaves, once, from an empty document of the same site, and then the page is opened again. Nothing is pressed a second time, so no value can change in between.

What a page wanted to say on a connection it keeps open (WebSocket, WebTransport, WebRTC) cannot be kept or shown: it is not a request that anybody else could send. There the card says that the page talks where nobody can read. After a yes to that card, and to no other, Pilot opens the page again, checks that it is the same as before, presses once and lets it talk during that press. The address is compared before anything is opened. The control, all the words and every frame, with its address, its place and its words, are compared before the press, and a frame that cannot be read counts as another page. That yes is for this page, its workers and the tabs it opens during that press. Every other tab of the browser stays watched, also one that this page opened earlier, and what it wants to say then is stopped. The same holds for every other yes: a tab that was there before the press cannot use it, not even for the very message of the card.

What the page sends while it opens cannot be known before, and is not stopped: the card says so.

#### What is stopped without a question

Two requests do not leave either, but nobody is asked about them and the page stays open:

- one to a site that has no part in the job, such as the visit counter of another company;
- one of a page that came only after the gesture, also after a message that already left.

The page stays open only when Pilot can read all of the request and nothing in it is of this job. That check knows what common sites do, by mistake or by habit. **It does not stop a hostile page**, which can always scramble what it says, and then say it when nobody looks. Of the job are what Pilot wrote, every value a card showed, the draft, and the name and marks of a saved login. Pilot looks for them in the address, in the names and values of the headers other than the cookies, and in the body, also when they are written for an address, for HTML or for a script, in base64 or in hexadecimal, one inside the other. From twelve characters on, a piece of a text is enough. A request that is packed, larger than 256 KB, or holds a code too long to tell what is in it counts as of the job.

Otherwise the page is closed as above. Without a yes there is no card either: the job ends there, and the bot says what was stopped. A common case is a counter that reports the address of a page of results, after Pilot searched for something. After a yes nothing more is asked: when what was approved went through, Pilot opens the page again, unless its own address holds a text of the job or it was a page that came after. It would send the same again with nobody watching, so there the job ends and the bot says what was done.

#### What Pilot does not watch between two gestures

Pilot watches the browser only from just before a gesture until the pages have been quiet for a moment. After that, while the model thinks, while a card waits for an answer and once the job is over, every page that is still open can send what it wants: save what was typed, send, buy or delete by a timer, or say on an open connection what it likes. Pilot does not stop it, does not see it and does not tell it. It never says that nothing was sent then. What protects there is only that a page whose request was stopped is not open any more, with the two exceptions above.

The kept request can hold keys and private words. It stays in the memory of the bot's computer, scrambled with a key that only the server has, and the server also keeps its fingerprint. The bot, which can run commands on that computer, can neither read it nor put another one in its place. It never reaches the model, the logs, the history or the database. It is good for one send, that page and that site, within the ten minutes. It is removed when it is used and goes at the end of the ten minutes or with the computer. The server forgets its key right before the send, at a no, at a Stop and when the card expires. If the cookies for that address changed in the meantime, for example because another account signed in, nothing leaves.

**Never twice.** Chromium can repeat a request by itself when a kept connection breaks, so each approved send leaves on a new one. If the site does not answer, answers with an error of its own, or the server restarts in the middle, the outcome is uncertain: the job ends, nothing is sent again, and the bot says that it does not know. For a day, a new card for the same site says that an earlier send may already have gone out.

How many yeses 32 ordinary shapes of a request need. They are invented, written from how such sites are usually made and never tried on a real one, so this shows the rule and says nothing of how often it asks in practice.

| Yeses | Shapes |
| --- | --- |
| One (11) | Contact form: plain, with a token, WordPress without a script, Rails, ASP.NET. An order in steps, a booking, a blog comment, classic web mail. A contact form a script sends to the form's own address, in parts or as JSON |
| Two (18) | WordPress with a script. A contact form with a robot check, or with its source and page. Mail sent by a script: plain, with an identifier and the time, as text and HTML, with an access key in a header, with the mailbox number in the address, JMAP. GraphQL. A chat with a random number. Rich text in pieces or as a tree. A cart, an order with a total the script works out, a ticket with a priority, a change to a profile, a calendar event in UTC |
| Two, and only the first request leaves (2) | Mail that is saved first and sent after: the draft is saved, the message is not sent. A site that counts the send with a request of its own right after it: the message leaves, the count does not |
| Never (1) | Data packed or encrypted by the page |

### The history of a job

Under the last message of a job, one line opens the list of what Pilot did: time, site, action, result, and who said yes and when. It holds no password, picture, code or text written in a field, only the name of the control. It is read through the chat, so whoever may read the chat sees it and nobody else, also in Reserved chats and for guests, and it goes away with the chat.

The results do not promise more than Pilot saw. When one part of an outcome is uncertain, all of it is: one rule, for every kind of step. «Done on the page» says that the page got the click, the key or the text, not that a message was delivered. «The message left once, and the site answered» needs a last answer of the site that is not an error, as told above. «Stopped before leaving» is for something the page did try to send. «Asked before doing it» says that Pilot pressed nothing: the page keeps a connection open that nobody can see into, so a person was asked first.

### What Pilot does not recognize

- A site that gives a payment or a deletion a harmless name, such as «Apri», when it needs no form and no request that changes something: for example a plain link to a page that acts just by being opened.
- A site that calls a payment «Avanti»: Pilot asks, but the card cannot say that it is a payment.
- What a page sends [between two gestures](#what-pilot-does-not-watch-between-two-gestures): a save that waits for a pause in the typing, a timer, a page that sends by itself as the job's first address opens.
- What [was stopped without a question](#what-is-stopped-without-a-question) may leave later, when no gesture is in progress. Pilot could read it and found nothing of the job in it. It does not find a text shorter than four characters, one that the page scrambled, turned into a fingerprint, translated or cut into pieces shorter than twelve, or one in a code of up to 128 characters that does not read as text. Such a request can also do something on its own, for example on another site that no card named.
- What a page that came after the gesture says on the connections it opens: where that is stopped, it is stopped without a question and the page stays open, though nobody can read whether it is of the job. The bot then says that it does not know what the page said.
- Sites that load more with a request that can change something (POST) as the page is scrolled. Pilot cannot tell it from a send, so it closes the page and asks, at every scroll that does so. Such sites cannot be used for now.
- A page that says only inside itself, without sending the browser on, that the message was not taken or that one must sign in again. The site did answer, and the history says no more than that.
- A site that saves the unsent message in the browser and sends it the next time it is opened, and another tab of the same site that was open already. Pilot closes the page it worked on, and nothing else.
- What the site made of a request let out after a second yes. Its page is gone, so Pilot says that the request left once and that the site answered, never that the message was sent. A site that needs a second request to finish does not get it.
- What a new page says during the step that opened it, on the connections it opens itself. Example: Pilot follows «Orders», the page of the orders opens a connection to its server and says hello, and Pilot does not ask. This holds only for the main page of an address that Pilot let through, not for its frames, its workers or the page before it, and never once something was held in that step. After a yes to a message it holds only once that message left: stopping such a page would leave it half made. From the next step on that connection is one like any other. Whenever this happens the bot says that it does not know what the page said there.
- Whether the site accepted what left on a connection. After a yes to the press, the outcome only says that nothing broke while Pilot looked.
- A request of a shared worker cannot always be held. Pilot sees that it left, stops the job and says so.
- The technical reports that Chromium itself sends to a site that asks for them (`Reporting-Endpoints`).
- What a request that only reads tells a site, also another one: a picture, data that a script fetches, a frame, or an address without a question mark.
- What a page sends as it goes away because Pilot opens the job's first address: no gesture is in progress yet.
- A download that a script starts by opening an address.
- A saved login where the name comes on one page and the password on the next, where the page scrambles the password itself before it sends it, or where the form is in a frame, in a closed part of the page or made for files. A password field that becomes readable while Pilot writes ends the same way. All of these go to the person.
- A site that says the password back later, on another page. Pilot covers the words it knows in what it reads, but not in a picture.
- A real key made only of letters that happens to read like words, or a short one made only of digits. On 20,000 invented keys of each kind, none of the usual long ones passed, and at most 2 in 1,000 of those with eight letters: the card then shows it to the person. A key under an ordinary name is shown as a code, as any value is.
- Readable words in a language whose pairs of letters are unusual in Italian, English, German, French, Spanish and Portuguese, under the name of a key: they are hidden, and the card says so.
- What a code stands for. The card shows it, not what the site does with it. A hostile page can put a meaning in a code, in a cookie, in something it names like an access key, or in the name it gives to a value of the draft when that name is an ordinary one.
- What a frame of another site or a tab the gesture opened tries to send. It is stopped, but there is no card for it: the job ends.
- A request to another address of the site leaves with the cookies the browser has for it, also when the page had asked to leave them out.
- In a draft, some sites cannot be used at all: data packed by the page, a text whose pieces cannot be put together for certain, a date in words that travels as a number. Pilot stops and leaves the send to the person.
- In a plain form that leaves at the first yes, a file on the computer's disk is compared by its name while it leaves, not by its content.
- A helper that the computer kills in the very moment it holds a request: Chromium then lets that request go. Stop, a lost line and an error of Pilot's own do not end this way.
- A message that a site sends only on a connection it keeps open, as many chats do. Nobody can read there whether it is the one on the card, so a yes to a message never lets it go from the page of the message: Pilot stops it and leaves the send to the person.
- The words a page gives as the reason when it closes a WebSocket, what it says on a WebTransport opened by the page that came with the gesture, and what an `EventSource` tells a site in its address, which is a request that only reads. What was in line to leave before the gesture leaves too.
- After a yes to a connection, messages of the other tabs on WebRTC that no function of theirs sends at that moment, such as one from a timer. Without that yes Chromium's own count shows them.
- What is said on a WebTransport that is open already. Pilot asks before every press on such a page. When a message was to be sent and was not seen to leave, the outcome is uncertain.
- Card numbers written in the text of a page: they are left out of the final text, but they can be seen in the picture.

And where it asks more than needed:

- A site that counts visits or clicks at its own address: a card, and a closed page, at every click that is counted. Such sites cannot be used for now.
- A visit counter of another company that also tells the address of the page, as most do, when that address holds a text of the job. Example: Pilot searches for «Paola Bianchi», the results are at an address with those words, and the counter there passes them on: the page is closed and the job ends, at the first click. The same goes for a counter that packs what it says.
- Links with a name of their own, such as a customer or a product. On 58 invented links of three sites Pilot asks for 18, and asked for 5 before this rule.
- A button whose script opens an address with a question mark, a reload of one, or a step back to one.
- Many sites search, or load their next page, in the background with a request that looks like a change. Pilot cannot tell it from one: it closes the page and asks. After the yes the request leaves, but its answer reaches no page, so such a site cannot be used this way. The same goes for a site that saves while one writes and does not bring back the draft.
- A page that sends something by itself all the time makes Pilot ask at any gesture, because nobody can tell whose request it is. A tab of the same site in the background counts too.
- A page that writes all the time on a connection it keeps open, such as a chat that says every second that it is there, makes Pilot ask, and open the page again, at nearly every press. There is no exception for regular beats: a message can look like one.
- A tab that was open already and talks on its connection while Pilot presses in another one: Pilot closes that connection. The tab stays, and most sites connect again by themselves. Ending only the call was not enough: just then a message of the pressed page could leave without a question.
- After something was stopped on a connection, what was typed on the page and not saved is lost, as with a request. A page that comes back with other words, such as a new message in a list, ends the job.
- A WebRTC call that the gesture begins in a tab it just opened cannot be taken back: the outcome is uncertain.
- Watching connections adds a little less than a second to each press without a yes, measured on a small invented page.
- Pages that load their content with a request that looks like a change, right after a link, stay without it.
- Pages that change all the time around a control: Pilot asks again, then gives up.
- A page that is not done within the time above although nothing was wrong: a worker that computes for long, a frame that rewrites itself as the link is followed, a computer with too much to do. The outcome is then uncertain.

What a page can send with as it goes away, and what happens to it:

| Way | What Pilot does |
| --- | --- |
| `beforeunload`, `pageswap`, `pagehide`, `visibilitychange`, `unload`, with `fetch`, `sendBeacon` or a form | Held. Uncertain when the page stays busy for more than three seconds |
| The same, listened to only during or after the gesture | Never runs |
| `freeze`, and a page that wakes up again with Back | Cannot happen: no page is kept |
| `fetchLater` | Cannot happen: switched off |
| A timer or a promise of the page that is gone | Never runs |
| A worker of the page | Waited for, then held |
| A shared worker | Waited for, then held, or uncertain when it could not be held |
| A service worker | Waited for, then ended together with its request. It starts again when the site needs it |
| A service worker that is asleep | Not waited for: it sends nothing. Its requests are held as soon as it wakes |
| A frame, also of another site, sandboxed, or taken out of the page | As a page of its own |
| A tab behind or one the gesture closes | As a page of its own |
| WebSocket, WebRTC and WebTransport, when a script of the page opens one or speaks on it | Held at the call itself, then the page is closed. After a yes to a card that says so, the page is opened and pressed again |
| The same, when the browser makes the call by itself, for example a timer on the `send` function alone | Leaves, and the outcome is uncertain |
| Reports of Chromium itself | Not held |

### Compare Pilot with the ordinary tools

`pnpm secondfire:measure-pilot` runs three invented jobs, three times each, with Pilot and with the bot's ordinary tools: 18 jobs, one at a time, on the same bot, computer and local pages, with the first of the two changing each time. It checks each result against what the site saw and publishes every job. Work time leaves out the time a question waited.

Alone, it starts a local installation whose model plays a part, to weigh Pilot's own pieces. The numbers do not compare the two ways, because that model never hesitates and the ordinary page tools are played too. Set `SECONDFIRE_FREEFALL_WORKER` and `SECONDFIRE_PILOT_CHROMIUM`.

With `--server`, `--bot` and `--exec "docker exec -i <computer>"` it uses a real installation and the bot's saved model, and spends its usage. Turn Pilot on for that bot first and accept who receives the screen: the command never accepts anyone new. It says yes only to cards of its own invented pages, at most eight for each job, and puts Pilot's switch back as it was. Put the session cookie in `SECONDFIRE_MEASURE_COOKIE`; it is never printed. Use a test bot with nothing else to do: the jobs stay in its chat.

### Try whole jobs on the real computer

`RUN_PILOT_COMPUTER_DOCKER=1 pnpm exec vitest run packages/testkit/src/computers/secondfire-pilot.docker.test.ts` runs whole jobs with the product, PostgreSQL, the supervisor, the built computer image (`pnpm sandbox:build`) and the packaged Freefall (`SECONDFIRE_FREEFALL_WORKER`). Only the model and the site are invented. One job sends a form after its card, one has a hidden send held and refused, one the same on a connection, one is stopped half way. Three write a message on an invented mail that needs a sign-in: one sends it once and then looks for the password in everything the model was sent, every table, the logs and the browser's files; one has its recipient changed by the page after the yes; one has the line cut after the message left. GitHub runs it in **Docker computer replay**.

## Remote desktop on a canvas

Keep this mode disabled until the application owner has verified a dedicated read-only account. A click on a painted control can have side effects. Only the application can enforce account permissions. Use a clean, dedicated browser profile without existing sessions. Never put usernames, passwords or customer information in configuration or titles.

Start an interactive owner run. Scheduled routines cannot use this mode. Use the same isolated worker and a vision model as described above. Set the exact HTTPS origin in `site` and add the following field to one operator, space and bot assignment on both API and worker. Omit `navigation` and `deviceId`.

```json
{
  "screen": {
    "readOnlyLogin": {
      "name": "demo",
      "credentialId": "saved-1",
      "savedAt": "2026-01-01T00:00:00.000Z"
    },
    "titles": ["Lobby", "Library", "Index"],
    "viewport": {
      "canvasWidth": 320,
      "canvasHeight": 160,
      "x": 32,
      "y": 16,
      "width": 256,
      "height": 112
    },
    "fingerprints": [
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
    ],
    "maxSeconds": 45,
    "forbiddenKeys": ["home", "F10", "ctrl+s"]
  }
}
```

### Review the application window

Stop old runs and update all components together. Title-only enrollments and pending screen approvals from older versions cannot run. Keep the application in the foreground on a dedicated, fixed-size canvas. Prefer a single published application. A raster cannot prove which process holds remote keyboard focus. Disable access to the operating system and unrelated programs on the remote host. If the host cannot enforce this boundary, keep screen mode off.

Measure `viewport` in native canvas pixels from the top left. Include only the safe interior of the application. Exclude launchers, other windows, title controls, system bars and sign-out controls. The visible canvas must use one CSS pixel per native pixel with no transforms, padding or border. A click at (0, 0) in the model's crop hits the top left of this rectangle at native scale. The browser maps resized crops back to the same bounds.

Replace all example fingerprints. In the same browser build and layout, review each permitted static screen manually using invented data. With one visible canvas, the following local browser expression returns its SHA-256 digest. It sends nothing and writes no files. Keep only the lowercase hex values in the same order as `titles`. Never enroll a confirmation dialog. Never learn a new digest automatically after a mismatch.

```js
await (async () => {
  const source = document.querySelector("canvas");
  const frame = document.createElement("canvas");
  frame.width = source.width;
  frame.height = source.height;
  const ctx = frame.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0);
  const bytes = ctx.getImageData(0, 0, frame.width, frame.height).data;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
})();
```

Every title has one distinct, exact full-canvas digest. The planner's frame revision identifies the reviewed pixels for that title. Before each mouse or key event, the browser checks a 17×17 patch around the click or the window center and compares the entire native raster synchronously. A one-pixel difference anywhere, including a clock, caret, changed data or an overlay, can stop the route. This mode is limited to repeatable static views. If content varies, keep it off. A stopped gesture may have delivered an earlier event. Check the application before requesting a fresh step.

### Image handling

Full native pixels stay in the managed browser. An isolated script takes temporary copies per call. Only a JPEG crop crosses the authenticated supervisor route to the worker. Freefall holds frames in process memory and sends them to the bot's model for planning and safety through the [model bridge](#model-bridge). No session telemetry, image files, screenshots in logs or images in approval records. The configured titles, bounds and digests are part of the approval metadata. Treat them as private.

Stop, completion or timeout (90 seconds maximum) terminates the planner. Temporary browser and worker buffers become eligible for reclamation. This does not securely erase memory or clear the source application. Sign out and discard the dedicated browser profile after testing. Disable model request logging, persistent caches, traces, crash dumps, proxy body logging and external forwarding before use. Verify retention settings independently. Clear the model service's caches or restart its isolated instance after use. Secondfire cannot erase data held by a separately administered provider.

### Start a route

By setting `readOnlyLogin`, the operator certifies the remote permissions. Use the saved login name, vault item ID and exact UTC `updatedAt` timestamp with milliseconds. Assign the login to this bot and space for that origin. Recheck permissions before updating a changed pin. Missing, replaced or disabled logins stop the route.

1. Request the saved login using a single `browser_act` action such as `{"kind":"fill_secret","field":"login","secret":"demo","site":"https://login.example.test/"}`. Confirm the login separately. The protected HTML form must submit a native POST and open the desktop in the same tab and origin within six seconds. A previously open desktop cannot start a session.
2. Use `browser_snapshot` for the configured destinations. These references stand for goals. The bot receives no page text. Ask for one destination with `browser_act`, for example `{"kind":"click","ref":"e3"}`. Review the site, destination, allowed screens and duration. Confirm once for this route. Standing grants do not apply.
3. Freefall receives cropped images in memory until the destination or Stop. List every permitted tab title exactly, including the starting screen (2–16 titles). A change invalidates commands from the previous title. Losing focus, human input, navigation, a title outside the list, revoked access, an uncertain result or a Freefall safety challenge stops execution. Start again with a fresh login. The session lasts at most 32 gestures and 1–90 seconds (default 60), subject to approval expiry.

The helper needs one fully visible top-level canvas with readable pixels, stable geometry and no form fields or frames. It sends synthetic mouse and keyboard events to that canvas only. Applications requiring trusted input, a different login flow or native windows need separate review. Only single left clicks, arrows, Home, End, Page Up, Page Down, Tab and Escape are supported. Add restrictions using `left`, `right`, `up`, `down`, `home`, `end`, `pageup`, `pagedown`, `tab` or `esc`. Text, Enter, shortcuts, function keys and deletion are always blocked. The bot cannot use other tools.

Run `node packages/testkit/secondfire-login.mjs local` with Chromium and the pinned Freefall dependencies on the Python path. The offline fixture compares restarting the official planner per gesture with keeping one planner for the same two gestures. It uses scripted local model responses. Timings exclude login, human approval and real inference. The runtime logs only the mode, elapsed milliseconds and count.

## Compare and upgrade

Changes in 0.3.1 that affect these sessions:

- A question about credentials, a signature or a payment ends with its reason. The session client accepts only those three reasons, for the approved button. Any other wording stops the session.
- An approved command carries `confirmed`. The client requires the mark after a yes and rejects it without one.
- A plan whose every line is refused stops after three turns.
- The engine asks before sending the same message twice. Secondfire's own approval, single dispatch and Stop checks still apply first.
- Session logs, app notes, voice and the updater stay off. The release adds no network address and no dependency.

The GitHub **Freefall navigation** check builds the server's runtime stage and runs its protocol, notice and Chromium tests on invented data. The adapter tests exercise the approval gate and stored effect replay. The update script prints `FREEFALL_UPDATE_AVAILABLE=yes` or `FREEFALL_UPDATE_AVAILABLE=no` for a recognized release. Missing status means unknown. Also check the exit code. Only a verified pin with passing tests exits zero.

1. Run `python3 -B infra/sandboxes/computer/secondfire-freefall/check_release.py` from a disposable checkout with Python 3.13 and the current locked dependencies available. It compares the latest stable GitHub tag and commit to the single `VERSION, REVISION, DIGEST` line in [stage.py](../infra/sandboxes/computer/secondfire-freefall/stage.py). It verifies the archive and runs the session tests against that release in a temporary directory.
2. On a new release, review the upstream changes and independently verify the commit and archive SHA-256. Run the same command with `--reviewed-sha256 <digest>` in an isolated environment without credentials. A different pin stays red even when the candidate tests pass. A changed archive for the current pin also fails. Never disable verification. Check the dependency locks, licenses, protocol, owner proof, capture bounds, model destination, logging, command ordering, confirmation and cancellation semantics. Submit engine changes upstream. Adapt only the external client.
3. Update the single pin, refresh the notice references, rebuild every affected package and re-run the check. Run `node --test packages/testkit/secondfire-navigation.mjs` with that Freefall on the Python path and Playwright Chromium available. Run the existing approval, host, supervisor, packaged notice and desktop checks in the isolated test guide. Verify a real vision model and Stop in a dedicated test deployment before enabling it.
4. The local browser comparison replays streamed model responses over loopback. It measures the official engine and browser boundary, including session startup, without inference, Docker transport, database checks or human wait time. Compare the same route with both settings in the deployment. Worker log entries named `freefall.navigation` contain mode, verified count and elapsed milliseconds only. The first interval begins at route start. Later intervals begin at the preceding verified action. Compare only completed routes with the same count.
