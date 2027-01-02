# Freefall navigation pilot and upgrades

The [upstream release](https://github.com/walidboulanouar/freefall/releases/latest) supplies the Python server, Capturer, model client, planner loop, command queue and structured safety decisions. Keep those sources unchanged. The worker starts a fresh private session over a socket pair. The browser remains the only executor. The previous offline demonstration and personal computer flow remain separate.

## Isolated setup

Use the [dedicated computer enrollment](secondfire-freefall.md) with a test operator, an isolated worker and a test site. Build the computer, supervisor and Secondfire server image together. The computer image includes the navigation client and its dependencies. The generated server Dockerfile also stages the [worker bundle](../infra/sandboxes/computer/secondfire-freefall/worker.Dockerfile) under `/opt/secondfire-freefall` for Linux x64 and Arm64. It contains the private interpreter, verified dependencies and notices. Only the server worker starts the planner. The browser has no connection to the model.

Freefall uses the model that is driving the bot's turn, for planning and for its structured safety checks: the one the person chose, subscriptions included, or the backup or computer model that took over. The model must read images. A text-only model gets a clear refusal before anyone is asked to approve. Bots that run in an external command-line program, Claude Code included, cannot use Freefall: such a program keeps prompts and images in its own files. They get their own clear refusal, also before anyone is asked to approve and before the bridge opens.

### Model bridge

Freefall has no other way to reach a model, and `continuous.py` refuses to start without the bridge's token. For each session the worker opens an OpenAI-compatible address on its own loopback interface and gives Freefall that address and a random token. Both end with the session. Freefall never receives a key, a login or the provider's address. Every call goes through the bot's normal model path, so the grant, the chat rule, the data level and the Pilot choice are checked again each time and its usage is recorded once under the same run. Cropped screen images therefore go to the provider of the chosen model. Choose a provider whose retention terms suit that content.

- Requests without the token are refused before their body is read and do not count toward the session's limits. The bridge never drops a connection that has not yet shown whose it is, because it could carry one of Freefall's checks. Past 32 of them at once the session ends. Another program on the same machine can therefore stop Freefall, but never make it click.
- A session allows 128 calls (a [Pilot job](#pilot-work) 200 in all its sessions), 16 at a time, 8 MiB per call and 30 seconds per answer. The time runs from the arrival of the request and includes reading it and checking the permissions. Only inline images are accepted.
- Freefall replaces a safety check that failed, timed out or cannot be read with its own keyword guess, which may allow the click. The bridge therefore ends the session on any call without a complete, valid answer, before Freefall can act. The same goes for a check that Freefall itself gives up on. It may drop only a plan it no longer needs, or its question about the press it expects (`press #N`) before the first plan. The bridge keeps that question, never its yes: when that press really comes and Freefall has not asked again, the bridge asks the model once more, and only that answer counts. `continuous.py` raises Freefall's own check limit to 40 seconds so that the bridge always decides first.
- The worker has the last word on a click. It passes on only a click for which the bridge saw the model's own yes to that exact command, and each yes counts once. A yes ends with the plan it was given for, also when it comes late. A check that never reached the bridge therefore allows nothing.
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

**Do not turn Pilot on for real sites yet.** Until now it was tried only on invented pages. It has [a computer of its own](#a-computer-of-its-own), and what these pages want to send by themselves is stopped from the very first one on, but this is still missing:

- A site whose page stays empty because Pilot stopped what it wanted to send by itself cannot be used with Pilot. We do not know how many real sites that is: none was tried yet.
- Pilot's browser opens no address of a private network, but nothing outside it stops the rest of its computer: see [what the way out does not do](#one-way-out).
- Pilot never knows that a login got in. It says that it was sent, that the site refused it, or that nobody knows. So a second question for the password in the same job is always a doubt, also where the login was good. For example, a shop takes the login and asks for the password once more before each payment. Pilot does not send it again, and the person goes on by themselves. When that happens in [two jobs in a row](#a-saved-login), «Always allow» ends and Pilot asks before the next sign-in.
- A site that says only in words that the login was wrong, with an answer that looks good and no field for the password, is not understood. A field that the page marks as wrong is no sign either, because it may belong to another form. Pilot says that it sent the login, no more. «Always allow» stays, so **on such a site a wrong password can go out once in every job**, until somebody reads the page and takes the yes back. After a job where the site forgot what was kept, the person is asked first. To end the yes there by itself would end it also on the sites where the login works and nothing proves it.
- A value that a site gave just now and that looks like a word or a number of the page, such as `scuro` or `2027`, is not hidden in what the bot reads. The sign-in it belongs to is not kept.
- A server that stops right as a site refuses a saved login never hears of the refusal. The next job takes that login for a doubt, so it may try once more.

When the end of a job is not sure, the server writes in its log why, as `pilot.end_unsure` with one or more fixed words (`PILOT_DOUBTS`), such as `answer` for a request the site never answered. They hold nothing of the page, its address or the person.

In a private chat, a bot with Pilot on can do a whole job by itself, in a browser made for that job. The person says yes once to the job, then once more to each delicate action.

One yes covers normal gestures for ten minutes, on the one site the card names: clicking harmless controls, writing in ordinary fields, scrolling, moving. It covers that job only. Time spent waiting for an answer counts, and a card nobody answered in ten minutes gives nothing. A request that waits for a yes has [ten minutes of its own](#a-request-that-waits-for-a-yes): a late yes lets it go, and then the job ends. It also ends with Stop, when Pilot is turned off, when an accepted receiver changes or when the computer restarts. It does not loosen the approvals of any other tool. A job makes at most 200 model calls. At the end the bot reads the page again and says what was done and what was not. Freefall may end a job on its own check of the screen, before its closing sentence, so the bot answers from the gestures that ran and from the page, never from that sentence alone.

Freefall proposes each gesture and rates it. Secondfire then judges it from what is really under it, read from the browser and not from the model:

- **Goes on alone.** Names made only of words in the closed list of harmless ones, links to another page of the same site when their name is in that list or is a usual part of a site (Contacts, Cart, Reports) and their address names no action, ordinary fields.
- **Asks for that one gesture.** Everything else. Names that send, publish, pay, order, sign, delete or sign in; anything that submits a form, Enter in a field included; names with an unknown word, on a link or a tick box too, letters that only look like others; icons, drawn areas, frames of other sites, frames drawn turned or scaled; a control inside another one that does something; links that run a script, download or leave the site. A click on any of these that has no readable name stops the job instead: a card could not say what it is.
- **Leaves it to the person.** Card, code and file fields, dialogs of the browser, and passwords other than [a saved login](#a-saved-login). There is no card for these. Pilot also stops when the front window is not the managed browser, when any other window is there right before it opens the first page, or when a person touches the screen.

No attribute a page can choose, such as `aria-expanded`, `role` or `contenteditable`, makes a control ask less. When Freefall itself asks, for example because it reads «Acquisti» as a payment, the question goes to the person.

**One site.** The site is the exact address: scheme, name and port, where only `www.` and the step from http to https are the same site. When a redirect, a new tab, a script or a link brings another site to the front, Pilot stops and asks again with its name. Before that yes no picture, name or text of it leaves the computer. The yes adds the site and no time.

**What a page sends.** One rule for every tab, new or already open, however its page got there: from just before the first page of the job opens until the job is over, no form and no request that can change something (POST, PUT, PATCH, DELETE) leaves the browser unless a person said yes to that very action and it goes to a site shown on its card. This also holds while the model thinks and while a card waits. A form that travels in an address counts as a form: a tab goes to an address with a question mark only when it is the address of the pressed link, because a script can put anything there or make the site do something. A frame inside a page may also load one that is not a form. Requests that only read go on. What a gesture makes its own page send [waits for a yes](#a-request-that-waits-for-a-yes), also when it only counts a visit for the site itself: nobody can tell that from a button that deletes with a number. Everything else is [stopped without a question](#what-is-stopped-without-a-question), and the final report names it.

**A page that takes its time.** The page before stays until the site answers, and may send something only as it goes away. So Pilot goes on watching until every page on its way is there, or its site says that there is none. After ten seconds it stops the loading, so that nothing is sent later unseen. The site was already asked, so that outcome is uncertain and the job ends: Pilot never calls it done. It asks the whole browser, not only the open page: a frame of another site is let go before it sends its last request.

**A page that is slow to go away.** Before a step is called done, every page and frame in the browser must have said either that it is still there or, as the very last thing it does, that it is gone. One that says neither within three seconds may still send something, so the outcome is uncertain and the job ends. A page says that it is gone with a request that never leaves the browser and that the rules of the site do not touch, so no site ever sees it. Whoever begins to listen for the end of the page after Pilot does, hears nothing: no script of the page runs once it said so. Workers are waited for as well, and one whose page is gone for the two seconds in which Chromium ends it. The page's own scripts can neither read this nor say it for the page. One that hinders it only makes the outcome uncertain.

Before the gesture every tab, frame and worker of the browser must confirm that it is watched. If one does not within four seconds, nothing is pressed, the job ends and the bot says why. The browser starts without pages kept whole for the Back button and without `fetchLater`, with which a page leaves requests for after its end; in a browser that has it Pilot presses nothing. When a job starts the browser's cache is emptied, because a page that was kept whole would wake up unwatched and send. Sites load their pictures and scripts again, and nobody is signed out.

**One gesture, one yes.** A yes to one gesture that leads to another site lets that gesture reach it and nothing more: to go on working there Pilot asks for the site. A job can have ten sites.

**After a yes.** Window, address, element, names, picture, the form with its address, method and hidden fields, and the frames of other sites are compared again. If anything changed, nothing is pressed and Pilot asks again. When the outcome of a gesture is unknown, when only half of it reached the page, or when something left that could not be held, the job stops, nothing is repeated and the bot says so.

Freefall receives a picture of the page and the names of its visible controls. Fields for passwords and cards, editable frames and closed parts of the page are covered before the picture is taken. A field stays covered once it was a password or held a card number, also when the page shows it afterwards. Their contents are never read, nor told at the end.

### A computer of its own

After the yes to a job the supervisor turns on a second computer, beside the bot's and from the same image. Pilot works only there, and it goes off with the job. With Pilot off nothing of this exists, and the bot's computer starts and browses as before.

- **Out of reach of the bot.** The second computer has a network of its own, no folder in common with the bot's computer or with the server, and a name that no request of a bot can give. A command of the bot finds neither its control port nor its screen, its processes or its cookies. It can end or fill only its own computer.
- **Empty, but for how a site knows a sign-in.** The browser starts with no history, and all of it is deleted at the end. Only what is told in [Staying signed in](#staying-signed-in) goes from one job to the next.
- **Files.** What a job downloads goes to the folder `Pilot` in the Downloads of the bot's computer when the job ends, so that everybody sees that it came from a site. Up to ten files of 25 MB each pass. The browser is closed first: when nobody can prove that it ended, no file passes, because it might still be writing one. Each file is passed alone, under a hidden name until all of it is there, and then beside those that are there, never in place of one. A link, a file with a second name elsewhere, and a name that leads out of the folder are refused. The bot is told which files came and which did not, and why. After a no, an expired card or a Stop no file is passed. A file never goes the other way: Pilot attaches none.
- **Never the bot's browser in its place.** When the second computer does not start, stops answering or ends, the job ends and the bot says so.
- **What the person sees.** While a job is open, the window that shows the bot's screen shows Pilot's browser, only to the person whose job it is. They can only look at it, except [while it is theirs to sign in](#the-person-signs-in). The server checks that at every request and again every second. The link works for the sign-in that got it and while that person may use the bot: signing out, changing account or losing the bot closes the window that is open too, and a picture that comes late is not delivered. A copy of the link shows nothing: on the web its page opens only in the browser of that sign-in. The app of a phone has no such browser. It gets a key with every link and shows it when it opens the page, in a header and nowhere else; the server keeps no more than a hash of it, in the link itself. The app shows it only at the address it has for its server, over https, and a window that opened with a key goes to no other address for as long as it is there. The link is made for the address the app came to: `WEB_ORIGIN`, or one in `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS` over https. At any other one no key is shown. On Android the app shows no key at all, because the system lets a window go on when the app takes more than a quarter of a second to say no. There the page says «Pilot’s screen is not available on Android yet». The web server tells the key to the API when the page opens, and not when it asks again every second. Without the key the page only says «Update the app to see the screen», so a preview of the link takes nothing and an app from before the key says what to do. The key falls with the link: when the job, the sign-in or the right to the bot ends. A window of the app that loads its page again by itself may leave the key out, so the app opens a new one in its place; until it does, that text can show for a moment. The page then connects once, with a ticket that is not in the link and lasts a minute. No browser keeps what that window loads, and no other site is told its address. Anybody else who may look at the bot goes on seeing the bot's own screen. Whoever takes control gets the bot's computer, and the job ends, except during that sign-in.
- **When it goes off.** Stop turns both off before it answers. So does the end of the bot's computer. When the supervisor dies, the second computer notices within a moment and turns itself off, and a supervisor that starts turns off any that is left, with its network. When Docker does not answer, it asks again until it does, and no other job waits for that. An answer that never comes is waited for one minute after the start gave up. Then the supervisor asks Docker what it has of that start, and only that counts. Off is not enough: a computer is called gone only when Docker does not know it any more. The server asks again too, also after a restart, until Docker says so. **That Docker does not see one now is not that none will come.** When the line to Docker breaks while it is asked for one, nobody knows whether it is still being created. So a start that nobody heard of stays open for ten minutes, however often Docker says that there is none, and every ten minutes the supervisor looks for what no job has and removes it, also what an earlier supervisor asked for. After those ten minutes, «there is none» is still only what Docker says at that moment. One that comes even later is found by that look, and only while Docker answers. A computer that comes that late was never turned on: no browser ran in it, and it holds nothing. It gives every start a name of its own and writes down that this start has to end before it asks for it, so whoever comes next turns it off when the server ends in between. Every attempt names the one start or the one computer it is for, so a late one never reaches the next computer of the same job. A start that is over before its request arrives gets no computer. By itself it goes off after thirty-five minutes at the latest. None is ever turned on again.
- **How many.** `SECONDFIRE_PILOT_COMPUTERS` is how many may be on at the same time on the server, two by default. A value that is not a positive whole number counts as two, and the supervisor writes it in its log. Each may use as much memory and processor as a bot's computer (`RAKAZO_COMPUTER_MEMORY`, `RAKAZO_COMPUTER_CPUS`), so a server needs room for that many more. Where there is more than one place, one person never has them all: with two, one job each. One job too many ends at once: the bot says that another job of that person is still going on, or, when others have the places, to try again later. A computer that is not on forty-five seconds after it was asked for ends the job too, whatever it was waiting for, and the same job can ask again.

It needs a Docker server where every computer has its own network. With `SANDBOX_SCREEN_NETWORK=internal`, where all share one, Pilot does no job. Several installations may use the same Docker server: each turns off only what is its own. In one installation one supervisor has Pilot: it holds `pilot-supervisor.lock` in the data folder for as long as it runs. A second one goes on with everything else, but does nothing of Pilot's: it turns on no computer and clears none, and it refuses to work in one, to end one and to stop a bot's computer that may have one beside it. It answers `pilot_elsewhere` and writes why in its log. It takes over once the first one is gone. Until then a Stop that reaches it is not confirmed, and is asked again.

**Updates.** A server asks the supervisor for sign-ins and files only when that supervisor says that it knows them. A supervisor of a version before does not know whose job a start is for, so with it Pilot opens nothing, nor does this supervisor turn on a computer for a server of a version before. The same goes for a supervisor, or an image of the computer, that does not say that its browser has [one way out](#one-way-out): update the server, the supervisor and the image together. **Update, or go back to an earlier version, only with Pilot off for every bot, no job of Pilot open and no computer of Pilot still to be turned off.** A job that waits for its person is open. A computer can still wait to be turned off when its job is over. Nothing waits when this gives `0` on the installation's database. The first line makes it fail, instead of giving a false `0`, for a role that may not see every row:

```sql
SET row_security = off;
SELECT (SELECT count(*) FROM pilot_work)
  + (SELECT count(*) FROM graphile_worker.jobs
     WHERE task_identifier IN ('pilot.turn-off', 'pilot.close-browser'));
```

This version still turns off what the versions before left waiting. A version before leaves alone what this one left, and then the supervisor's clean-up and the computer's own time limit are what is left. A server of the version before cannot open the links to Pilot's screen that this one gives, nor this one those from before, and the two versions do not agree on how a person gives the browser back. A job that is open during an update, or a return to the version before, is not taken up again, because in the earlier version Pilot worked in the bot's own browser. A card from before allows nothing: the job is told as uncertain when it had done something, or as not started. What was on hold there is never let go, and its pages are closed when the job's time is over. A yes for good has the same name in both versions, also one given again, so each lists and takes back what the other wrote, and never a later yes by the name of an earlier one. The history of a job stays readable after you go back: the end of a yes for good is told there as a saved login that was not done. A line that a later version wrote and this one has no words for is left out. Taking back a permission that is not there any more fails, and the list is read again.

#### Who can see it and who can turn it off

These are all the ways there are. Each list has one rule in one place, so a new way has to go through it.

**Seeing.** `screenFor` (`secondfire-pilot-screen.ts`) says which screen a person may have: the bot's, Pilot's or none. It reads the database each time, so a restart changes nothing. A browser that a person signs in with is only for that person with their hands on it. Nobody watches it, that person included, until it is confirmed gone.

| Way to see                                                       | What asks the rule                                                                                                                      |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The window and the small live preview, on web, desktop and phone | `computer.screenUrl`, before it gives a link                                                                                            |
| The window with keyboard and mouse                               | The same, and once more when the link is ready                                                                                          |
| A link that is open already, whoever opened it                   | The screen proxy, at each request and every second                                                                                      |
| The still preview and «Save screenshot»                          | `computer.preview`, before the picture and again when it is there                                                                       |
| A recording to teach the bot                                     | Before it starts. One that runs already, and the pictures it ends with, are of the bot's computer by its id, so they never show Pilot's |
| Another person who may look at the bot                           | The rule looks for a job of the person who asks, so they get the bot's screen                                                           |
| When Pilot's screen does not answer                              | The rule again. The bot's screen comes back only when the job is over                                                                   |

These never reach it, with or without the rule: what a voice call sees or controls, which is the person's own computer; the bot's tools, commands, files and terminal, because only the server's own code for a job names Pilot's computer and the supervisor refuses it on every other route (`isRakazoContainer`); other computers, because it has a network of its own; Pilot itself during the person's turn, because nothing is connected to the browser. What is left of the turn afterwards is in the cookies that are passed on, told in [The person signs in](#the-person-signs-in).

**Turning off.** On the server only `closePilotBrowser` (`pilot-browser.ts`) does it. It writes a job in the database that names the one start and its container, tries, and takes the job away only when the supervisor says that it is gone, and never within ten minutes when nobody heard which one it was. On the supervisor only `remove` (`pilot-computer.ts`) does it, by the id of the container after it read its labels again, and the time limit stays until Docker says that it is gone.

| Who turns it off                                                                                                                           | How it is found                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| The end of a job, also after a no, a skip or an expired card                                                                               | Its id                                                   |
| «Ho finito», before the next computer of the job starts                                                                                    | Its id                                                   |
| «Esci» for that site during the turn, at once and by the job written in the same step                                                      | Its id                                                   |
| A reopening that fails or leads to another site                                                                                            | Its id                                                   |
| The job written in the database, from before the computer is asked for                                                                     | Its id, or the name of its start when nobody heard of it |
| A start that fails, whose answer is lost, or that comes after a no or a Stop                                                               | Its id, or the name of its start                         |
| Stop, and the end or the next start of the bot's computer. Turning Pilot off for the bot and handing the bot to a guest go the way of Stop | All that are beside that computer                        |
| The time limit: ten minutes and twenty seconds for a person, 100 seconds from when its end is asked for                                    | Its id                                                   |
| The clean-up of the supervisor, when it starts and after each attempt                                                                      | All of this installation that no job has                 |
| The computer itself, when the supervisor dies or after thirty-five minutes                                                                 | Itself                                                   |

Two of these at the same moment have one outcome. The card takes one answer, and the first of «Ho finito», «Esci», Stop and the end of the time decides. After «Esci» or Stop nothing goes on, also when «Ho finito» came right before. When «Esci» comes while the next browser is being turned on, that one gets nothing of the sign-in and goes off.

### A site without https

It counts as a site of its own: a yes to `https://example.com` is no yes to `http://example.com`. A saved login never goes to one. What Pilot writes there after a yes travels in the clear, so the card that opens such a site and every card for an action on it, or that leads to it, say: "This site is not secure: others on the network could read what you send."

### A saved login

When Pilot meets a password field it looks for a login in the vault. It uses one only when the person chose it for this bot in this space, it is the only one, and it was saved for exactly this address: scheme, name and port, read from the browser at the moment of the press. A site that looks the same, another port, a page without a lock or a frame never gets it. The rules of the vault for spaces, guests, chosen bots and «Block» stay as they are. Everything else about signing in, such as a one-time code or a check against robots, is for [the person](#the-person-signs-in).

The card names the site and the login. When Freefall itself asks, Pilot ignores any standing permission for this login and offers a single use only. «Always allow» exists here and nowhere else in Pilot: for that person, bot, site and login, in the person's own private chat. A side chat is not one: there it is neither offered nor used, so clearing the chat, which deletes its side chats, never takes away what tells that a login by it is on its way. It ends when the login changes, when the person takes it back in the list of permissions, or when the login is set to ask each time.

Each yes for good has a name of its own (`grant_id`), new each time one is given, also for the same login and site. These are all the ways in which one ends:

| Way                                                                       | What tells which yes                                                                          |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The person takes it back in the settings                                  | The name of the yes that the list showed. An old page takes back nothing that was given since |
| The site refuses the login                                                | The name of the yes the job went by                                                           |
| Two jobs in a row end with [a doubt](#a-saved-login) about the login      | The name of the yes the job went by. The count is on that yes                                 |
| The person says «Always allow» again                                      | The new one takes the place of the old one, with a new name                                   |
| The login is changed, removed, taken from the bot or set to ask each time | The login and its last change                                                                 |
| The organization allows no «Always allow»                                 | All of them stop counting                                                                     |
| Pilot is turned off, or the bot is deleted                                | The bot                                                                                       |

The first three go through one place in the code (`thisYes`), and a job looks at its own yes by the same name before each step. «Esci» for a site does not end the yes: it takes away what was kept, and the next job signs in again.

**The page never holds the password.** Pilot writes two random marks in the fields and presses. The browser stops the request as it leaves, and only there, outside the page, the marks become the real name and password. That happens once, for a plain form or JSON sent with POST to that same address by the page itself. A mark that goes anywhere else stops everything. The answer is read before the page gets it: one that says the password back, or passes the request on to another address, is not shown. No picture is taken between the first mark and the end, and the fields are emptied. So a page that copies, shows or stores what is written gets only a mark. The password never reaches the model, a picture, the text read from the page, logs, errors or the history.

The yes, also «Always allow», is for that one request. Anything else that the site then wants to change, even on the same address, is stopped and named in the final report. If it needs a gesture, Pilot asks for that gesture.

With «Always allow» nobody is asked, so that very yes is looked at once more right before the request with the login leaves the server. When it was taken back meanwhile, given anew, or the organization allows none any more, nothing is sent, and Pilot looks at the page again.

By one yes one login goes at a time, also when two jobs work on different computers. In the same step in which it looks at the yes, the job writes on it that it sends now. That goes away together with what came of the login. A job that found a doubt keeps it until its end is written, because only then the doubt is taken away or stays: no other job adds one of its own meanwhile. Another job that finds it there asks the person. A Stop does not free it either while the login is on its way: it stays there until what came of it is written or the computer is surely off. When the job that had written it never said what came of it, for example because the server went down, time alone frees nothing. It takes the word that its computer is off: the supervisor's about that very computer, or a confirmed Stop of the start it worked beside. The server goes on asking for that word until it has it, also after a restart. Then that login may have left, and it counts as a doubt.

**When that Docker is gone for good** nobody can give that word any more, and the yes stays taken: every job asks the person. The way out is by hand, in this order:

1. Make sure that the machine where that Docker ran is off, so that no browser of it can still send the login.
2. Take the yes back in the list of permissions.
3. Say «Always allow» again on the next card for that login. The new yes knows nothing of the old one.

Do the first step before the server is given another Docker. That one never had the computer, so it says that it is gone, and the yes is free although the old machine may still be on.

Pilot signs in once on each site in a job. A refused login goes to the person. What came of it is decided in one place (`loginCame`), from the answer to that very request, and stays with the step until the report:

| State   | When                                                                                      | What the bot may say                      |
| ------- | ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| Tried   | Pilot let it go once, the site answered, and nothing proves more                          | That it was sent, and what the page shows |
| Refused | The answer to it had a number from 400 to 499, also when the rest of the step is in doubt | That the site answered it with an error   |
| Unknown | It may have left, and no sure answer came                                                 | That nobody knows                         |

A login that did not leave has none of them. The report never counts a login among what was done, and the bot never says that it got in: a page that says «wrong password» can look like any other.

What it means for «Always allow» is decided in one place too (`settlePilotLogin`):

- **A refusal** ends it at once, with what was kept.
- **A doubt** does not. It is a doubt when the site asks for the password again in a job that sent the login, right after it or later, or when the login is unknown or was cut off. In that job no login goes by itself any more, what was kept is deleted, and the person goes on.
- **Two jobs in a row** with a doubt end it, because each try more can lock the account. The history of that job says «“Always allow” has ended for this site: in two jobs in a row the sign-in could not be verified. You will be asked before the next sign-in.», and the bot says so as well.
- **A job that sent the login and ended for sure without a doubt** takes away the doubt it had found as it sent, so the count starts again. A doubt that a later job wrote meanwhile stays. A new yes starts the count again too.
- **A kept sign-in that a site forgets** is never a doubt: many sites end one after some days. It is deleted, and that job asks the person.
- **A login that went by a card** changes nothing here, whatever came of it: the yes on a card is for that card. Only «Always allow» on that very card is a yes that its own login goes by.

All of it is two values in the row of that yes: the job of the last doubt, and the job that sends now.

#### The person signs in

When the site of the job asks to sign in and Pilot has no login that gets in, the job stops and the bot's card asks its person to do it. They take control in the window where they watch the bot's screen, sign in with whatever the site wants, and press «Ho finito». «Salta» and Stop end the job.

- **A new browser.** Before the card the computer of the job goes off, with everything that was stopped in it, so none of that can leave later. Another one takes its place, empty: nothing holds what the person's browser sends, so it gets no sign-in of before. A draft that Pilot had prepared is lost.
- **Nobody looks.** While the person has it, no part of Pilot is connected to the browser. The model is not called, no picture is taken, nothing is recorded or taught, and what the person writes is not stored. What they press there is theirs, and asks no card.
- **Ten minutes.** Then the job is over and nothing of that browser is kept. The server closes it, and the supervisor does by itself twenty seconds after the ten minutes when it heard nothing. The card first says that the time is over. It says «closed» only when the browser is confirmed gone, and until then the closing is tried again, also after a restart. «Esci» for that site in the bot's settings ends the turn. Two things are immediate, in one step: the sign-in is taken away, and no window leads to that browser any more. The rest comes right after: the card is answered as with «Salta», the screen is theirs no longer and the browser goes away. That same step writes it all down, so when the server ends or one of them fails, it is tried again, for the first time some ten seconds later, until it is done. That needs the database and its queue: while they do not work, the card can stay without an answer. It ends only the hold on the screen that they had at the first «Esci», never one that they took since, also when they press it again. The person's time is not taken from the ten minutes of the job.
- **Until it is gone.** From the moment the person has the browser to the moment it is confirmed gone, there is no picture, no recording and no view of it, still or live, also after «Ho finito» or when the time is over. A view that is open closes. Only the window where the person has their hands on it shows it, and only while it is their turn.
- **How Pilot goes on.** Never in the browser that the person used. Keyboard and mouse are taken from them first. Then their pages are closed without being read, and that whole computer goes away, with what the site kept outside cookies and with the account of any other company, such as Google. Only when it is confirmed gone, another one is turned on for the same job, empty. It gets the cookies that a browser would send to the exact address of the job, its path included, and of these only the ones that no script of a page can read and that Pilot can hide in a text. Pilot begins to watch, and only then opens that address again. When one of these steps does not go through, or the address now leads to another site, the job is over and Pilot does nothing more there. It never says that the person signed in, only that they used the browser. The job goes on only on the site it began with, with the minutes it had left. A site it reaches later asks again.
- **Cookies shared by the names of one company.** Many sites need them to know who signed in, so they can be among those cookies. Three things hold for them. They enter only the new computer of that very job. They are never kept for another one: what [stays](#staying-signed-in) is still only the cookies of that exact name. They are never in a log, an error, an answer of the server, or what the bot and the models read.
- **Once in a job.** When the site still asks, Pilot stops and says so. It does not send the person again, and no saved login either, because many tries can lock an account.

What it cannot do:

- A company can refuse a browser it does not trust. Google may. Pilot does nothing to get around that.
- Passkeys, fingerprints and security keys of the person's own computer or phone do not reach this browser. A password, a code or a confirmation on the phone does.
- It needs https. On a site without it the job ends, as before.
- Afterwards Pilot reads the pages of the site, with what they show of the account, such as a name.
- A site that keeps the sign-in outside cookies, in the storage of its pages, does not know the new browser. It asks again, and there Pilot stops: it does not try a second time. Such a site cannot be used with Pilot yet. The same holds for a site that needs a cookie which scripts can read, or one too short to be hidden.
- What the person downloads meanwhile is not passed to the bot.
- Turning on the new computer takes some of the minutes the job had left.
- When Secondfire restarts during those ten minutes, the browser stays the person's: nothing of Pilot starts, and the card is still there. If nobody comes back the supervisor closes it when the ten minutes are over. When the supervisor is the one that restarts, the browser goes off at once.

#### Staying signed in

A job opens a new browser. So that nobody need sign in each time, Secondfire can keep how a site knows a saved login, or the person who [signed in there by themselves](#the-person-signs-in), and give it to the browser of the next job. For each site there is one: the newer sign-in takes the place of the other.

- **When it is kept.** For a saved login, only when this very job signed in with it, and only when the person said «Always allow» to it. With a yes for one time, or a login set to ask each time, nothing is kept. For a person, only when they pressed «Ho finito» in this very job and the page of the job then opened again. It is written at the end of a job that Pilot is sure of, once the browser is proven to be gone. After a Stop, or an end nobody is sure of, nothing is. Until the new one is written, the one from before stays, whichever of the two it is.
- **When it is given back.** Only to a job whose first page is on that site, after the yes to that job, and, for a saved login, while «Always allow» still stands. That is looked at again after the sign-in was unsealed, right before it goes to the browser: a no, a Stop, a change or «Esci» that came meanwhile counts. From that moment the job carries that very yes. When it is taken back, given anew in another job, or its login changes or leaves the bot, the organization allows no «Always allow» any more, or the person presses «Esci» for the site, also while they have the browser themselves, that job does nothing more: the step already under way ends, which can be the opening of the first page, and the next one does not begin. The browser that a person signs in with never gets one, because nothing holds what it sends. The browser gets it once everything it sends is held, before the first page opens. When that hold does not start, the job ends and no site gets anything. A site the job reaches later is signed in to with the card, or with «Always allow». When the person gives the browser back, the next computer of the same job gets what the site needs to know them, also what is not kept for the next job.
- **What is kept.** Only the cookies of that exact name, for https, which no script of the page can read. Each goes back with its own rule about other sites, and one without a rule as `Lax`, so a page of another site makes this browser send no more of them than the one before. Those shared with the other names of a company, those that scripts can read, those tied to another site around the page, and what a page keeps in its own storage are left out. When one of those cookies is too short to be hidden in a text without spoiling it, nothing of that site is kept. Many sites therefore forget the browser, and Pilot signs in again, or asks the person again. This is wanted for now: it gets wider only after trials with real sites.
- **Whose it is.** Each saved login has its own for each bot that was chosen for it. What the person did by themselves is for that person, that bot and that site. Neither another bot nor another person gets it, and the bot's own browser neither has it nor sees it. Pages that share one name are one site to a browser, also when they belong to different people, sit in different folders or answer at different ports: do not save a login for a name where somebody else can publish pages.
- **Where it is.** In the database, sealed like the login itself. It is never in a log, an error, an answer of the server, not even to an administrator, an export or a move of a space. A backup of the database holds it sealed, as it holds the logins. An installation that keeps its secrets in an outside store keeps none, and Pilot signs in at every job. A site with more than 150 KB of such cookies starts anew each time.
- **When it goes.** At once, in the same step, when the login is removed, changed in any way or taken from the bot, «Always allow» is taken back, or the bot is deleted. When Pilot is turned off for the bot, it is not given to any job any more. The person sees the sites, never what is kept, under «Siti dove Pilot è entrato» in the bot's settings, and «Esci» takes one away. A job that is going on does not bring it back. A job that is over, or was allowed before the last one that used it, neither writes nor deletes it. The database numbers the jobs, so two of the same instant have an order as well. One that cannot be opened any more, because its key is gone or its form is not known, is deleted. The commands that change the keys of the installation delete all of them [before the first key changes](#when-the-keys-of-the-installation-change). This does not sign out on the site itself: for that, use the site's own list of devices.

When a page says a cookie that scripts cannot read in its text, the bot and the models read «•••» in its place. That holds for every value a site gave during the job, also one it replaced since. Pilot knows them as they are and as an address writes them, not scrambled or cut in pieces. One of five to seven characters is hidden where it stands alone, in large or small letters, in a text, an address or the name of a file, and only when it has both letters and digits. A word or a reference of the page that is the same as such a code is hidden with it. A shorter one is not, nor is one of up to fifteen letters alone or up to seven digits. [Pictures](#which-pictures-are-covered) have a rule of their own. A file whose name has such a value, also without its signs, is called `download`, with its ending. **A file is passed as it is**: a site that writes such a value in one shows it.

##### Which pictures are covered

Only the pictures that Freefall and its models get are covered. Pilot looks for such values as text on the page twice, right before the picture and right after it. When what it has to hide is not the same or not in the same place the second time, that picture is thrown away.

- **What shows only for a moment between the two looks is not found**, and the picture can hold it. A page that stands still has nothing of the kind. One that moves by itself, or shows a code for an instant, can.
- **Pilot does not look for such values in images, canvases, videos and drawings.** They are in the picture as they are. That Pilot does not look there does not mean that nobody reads it: a model can.

| What the page shows such a value in                                                                                                                                                       | In the picture for the models                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Its text, a field, a list, the words that stand for a missing image, a frame of the same site, an open part of the page, the text of a drawing, also where the drawing repeats it (`use`) | Covered                                                                                                                                                               |
| A frame of another site, a closed part of the page                                                                                                                                        | Covered whole, whatever is in it                                                                                                                                      |
| Text that only a style adds, alone or together with the words right before or after it, in large or small letters                                                                         | In doubt there is no picture. While that stays so the job goes no further, and ends. Icons, marks and numbers that a style adds are no such value, and change nothing |
| An image, a canvas, a video and its captions, a drawing from a file of its own                                                                                                            | **Not covered.** Pilot does not look inside, and the models get it as it is                                                                                           |
| Text in another form: scrambled, turned round, or cut in pieces that stand apart                                                                                                          | **Not covered.** Pilot does not know it                                                                                                                               |

The person sees the browser as it is: the live view, the small live preview, the still preview and «Save screenshot» are never covered. Only the person whose job it is gets them, and nobody while the browser is [theirs to sign in](#the-person-signs-in), except in the window where they do it. A picture they save is an ordinary file of theirs.

Pilot does not refuse every page with an image, because nearly every page has one.

Pilot never tries a login again and again, because that could lock the account: it tries once in a job. When the site asks for a password again after that, it depends on [what came of the login](#a-saved-login):

- **Refused.** A site that answers as if all went well and shows the form once more is not one of these. «Always allow» and what was kept end, and the person is told that the site refused it.
- **Tried or unknown.** What was kept ends. «Always allow» stays the first time, and ends with the second job in a row. It is not told as a refusal.

In both cases the person is asked to [sign in by themselves](#the-person-signs-in).

When a site does not take the kept sign-in any more and asks for the password, that sign-in ends and the card comes back in the same job. «Always allow» stays, and nothing counts against it: many sites end a sign-in after some days.

##### When the keys of the installation change

The commands that change keys are `content-encryption migrate`, `rotate`, `rotate --reencrypt`, `reencrypt` and `decrypt`. A trial run (`--dry-run`) changes nothing here.

Keys change only while Pilot does nothing, and Pilot does nothing until the change is finished:

- **A job is open: the command is refused.** A job counts from the yes on, also while it still waits for its turn. No key has changed. It says how many jobs are open. Stop them in their chats or wait until they are over, then run the same command again.
- **A job that died does not stand in the way for long.** One that a server left behind, or whose yes was never used, stops counting eleven minutes after the end of its ten, and the command says that very moment. If it goes on after all, it opens no browser: right before it asks for one, a job looks whether its ten minutes still run and no key is changing. A computer of Pilot that is still to be turned off never counts: its job is over, and nothing is written for it any more.
- **Then Pilot closes.** In one step, before the first key changes, the command writes down that it began and deletes every kept sign-in, so nothing is ever left under an old key. From then on no job begins: the bot says so instead of asking for a yes, and a yes to a card from before is refused.
- **Pilot opens again only when the change is finished.** The command writes that at its end, when nothing failed. If it breaks off, is stopped or could not change something, Pilot stays closed, also after a restart. The command says what to run, and `content-encryption status` says it again later.
- **Not all at once.** The items change one after the other. A command that broke off leaves some under the new key and some under the old one, and that is why Pilot stays closed. `status` says which command it was, not which item failed: run it again and read what it writes.
- **To resume it,** run the same command again. `rotate --reencrypt` also finishes a `rotate` or a `reencrypt`. Another command does its own work and leaves the first one unfinished. When one item can never be changed, its line in the output names it: whoever owns it removes it or saves it again, then run the command once more.
- **To take it back,** run `decrypt` after a `migrate`, or `migrate` after a `decrypt`. For a `rotate`, make the key from before the active one and run `rotate` again. A `reencrypt` can only be resumed.
- **One command at a time.** A second one is refused and changes nothing. When the connection that says so is lost, the command stops, and has to be run again.
- After every key change each site asks to sign in once more.
- A version from before does not know this. While you update or go back, change no keys, or do it from the version that is in service, with no Pilot job open.

### A draft, one yes, one send

When a press would send a form with words in it, the card shows all of it: each visible field with its label, whom it goes to, the whole text, the names and sizes of attached files, and what the page holds without showing it. Hidden values that can mean something, such as an address, an account number, an amount or words, are in full view. The others are in a list that opens: empty ones, single words and technical codes. Characters that nobody can see or that turn the text around are written out, such as `[U+202E]`, and so is a letter of another alphabet inside a Latin word or address. A text too long for a card is never sent by Pilot.

The card also says where it goes, with the whole path of the address. The yes is for that content. The form is read again before the press, and then the request itself is compared as it leaves. The rule is closed: a value may leave only when the card showed it. There is no list of suspicious things to look for. Everything else stops the send:

- **A plain form** leaves with the fields, address, method and format it had at the yes, hidden fields included. One field more, one less or another address, and it stays.
- **A request a script builds** may hold the values of the card. Any other value, in the body, the address or a header, stops it. When the whole message is there, a new card shows what is more, by name and value, and where it goes. So sites that send with a script need two yeses, and so does a button without any field, such as «Pay».
- **What cannot be read for certain** stays: the same JSON name twice, parts of a form written in an unusual way, packed or encrypted data.
- A number keeps its own name: an amount cannot take the place of another one. When a number or a date of the card travels under another name or in another form, the new card shows it as it leaves, and for a moment also what it is on Pilot's computer.
- A text that an editor sends cut in paragraphs is the same text only when its pieces, in that order and at the same place of the request, are all of it, with none more, twice or missing. Styles and links in it are shown like any other value.

Every value is shown as it is, also a random code or the time. The card adds what it could make of it: «A technical code», «The time of the send», or the words it can read inside a longer or a signed one. Only two things are not written out:

- A value that goes by the name of a key, such as an `Authorization` header, `api_key` or `session_id`. It is shown only when all of it is an address, an amount, a phone number, a bank account or readable words, also when it was written with percent signs. Otherwise none of it is, so half a key never shows and no recipient disappears in silence: the card gives the name and the number of characters, and says that it looks like a key but that Pilot cannot be sure. Of a signed code the card shows what anybody can read in it, and never the signature. The mark by which a site knows its own form again, such as `csrf_token`, opens nothing and is shown like any other value.
- Empty values with an ordinary name, and the headers that the browser itself writes, when they look as it writes them.

Line ends, repeated spaces and markup that only gives the same words a form, such as `<p>` or `<b>`, do not count as a difference. Comments, scripts, styles and attributes do.

If the site answers the message with an error (400 to 599), the outcome is uncertain and the job ends. The number does not say whether the site acted on it all the same: one that answers 408 or 409 may have. So Pilot never says «not sent» there. When the site sends the browser on after it took the message, only a good last answer from that same site counts. If the line breaks there, or it leads to another site or to a page with a password field in view, the outcome is uncertain. If the page wants to send something more once the message left, that is stopped and the outcome is uncertain, because the message may need both, and the first may only have been the draft. The bot then says that a first request left and that the next one was stopped, and the history says: «The site answered. A later request was stopped.» Pilot has no safe way to tell a visit counter from the second half of a send, so it never calls the whole step done. This holds for a form and for a request that waited in the browser alike, and also when the next one goes to another site and holds something of this job or something Pilot cannot read. A word that hears no answer (`sendBeacon`), or that a page says as it goes away, is stopped and named, and the message still counts as sent. When the last word of a page arrives only once the next page is there, as happens at times on a busy computer, nobody can tell whose it is, and the outcome is uncertain. Pilot listens until the page is quiet for a moment. What the page wants to send later is stopped as well, but then the history goes on saying that the message left once.

### A request that waits for a yes

When a gesture makes the page send something without a yes, Pilot keeps that very request in its hand, in the browser, just before it leaves. The card shows all of it. After the yes Pilot lets it go as it is, one time, and the page gets the answer as if nothing had happened. Nothing is written again and nothing is pressed again.

- **One at a time.** The first request of a gesture that can be shown waits. The others of the same gesture are refused, and the outcome says so. One that is too large, or that nobody can read for certain, is refused as well.
- **Ten minutes.** Then the request is refused and the page is closed. The card and the history say that nobody answered and that it did not leave. The time was tried up to fourteen minutes on a real computer.
- **The page has to be the same.** When the yes arrives, Pilot looks again: the same tab in front, the same page and address, the same cookies for where it goes, and the page still waiting for it. If the page gave up, went elsewhere or was closed, the yes does not count any more, nothing leaves and nothing is tried again. The card says so.
- After a no, a Stop or the end of the ten minutes the request is refused, never let go.
- The bot's computer stays on until the job is over, also when nobody answers. An idle computer turns itself off after ten minutes, just as the card expires, and then nobody could say that the request did not leave. A Pilot job keeps it on for twenty-one minutes at most.

What a page wants to say on a connection it keeps open (WebSocket, WebTransport, WebRTC) cannot wait like that: Pilot stops it at the call itself. The card says that the page talks where nobody can read. After a yes to that card, and to no other, Pilot opens the page again, checks that it is the same as before, presses once and lets it talk during that press. The address is compared before anything is opened. The control, all the words and every frame, with its address, its place and its words, are compared before the press, and a frame that cannot be read counts as another page. That yes is for this page, its workers and the tabs it opens during that press. Every other tab of the browser stays held, also one that this page opened earlier. The same holds for every other yes: a tab that was there before the press cannot use it, not even for the very message of the card.

What the page sends while it opens cannot be known before, and is not stopped: the card says so.

#### What is stopped without a question

These do not leave, and nobody is asked:

- a request to a site that has no part in the job, such as the visit counter of another company;
- one that a script of a page sends when that page came only after the gesture, also after a message that already left. A form that such a page sends by itself gets a card;
- one that a page sends in passing, as it goes away or to report something (`sendBeacon`);
- anything a page sends by itself between two gestures, or while a card waits;
- the first word on a connection that a new page opens.

Then the outcome never says «done». Under the action, the history says that the page wanted to send something more, that Pilot stopped it and that the outcome is uncertain. The bot says the same, and where to check.

There are two cases where it is known what was stopped. One is the first page of the job, told in the next part. The other is a click on a link that did nothing but open its page. The history then says «Page opened. Some parts may be missing: Pilot stopped what the page wanted to send by itself», and the bot says the same. It is never told as done. Pilot says it only when it saw all of this: the click needed no yes; the browser asked for the very address of the link, with a request that only reads, in the same tab or in a new one that the page of the link cannot reach into; a good answer came, all of it, and the page finished to load; no other page came after it; and everything that was stopped was of the new page. If the page of the link wanted to send something at the click, as it went away or later, the outcome stays uncertain: that may have been a save. The same goes for a form, a button that opens a page and a link that needed a yes. The page is stopped and closed just the same.

When the link opens a new tab, the page of the link stays behind it. Pilot waits up to two seconds from the click for what that page wants to send, and then the outcome is uncertain. What it wants to send later is stopped as well, but the sentence was already said: the history changes to uncertain with the next step or at the end of the job.

There is one exception. A request to a company that has no part in the job, which Pilot can read whole and which holds nothing of this job, is stopped and named, and the action stays «Done on the page». Of the job are what Pilot wrote, every value a card showed, the draft, and the name and marks of a saved login. Pilot looks for them in the address, in the names and values of the headers other than the cookies, and in the body, also when they are written for an address, for HTML or for a script, in base64 or in hexadecimal, one inside the other. From twelve characters on, a piece of a text is enough. A request that is packed, larger than 256 KB, or holds a code too long to tell what is in it counts as of the job. This check knows what common sites do, by mistake or by habit. **It does not stop a hostile page**, which can always scramble what it says, and then say it once the job is over.

#### The first page

Pilot takes hold of its empty browser before it opens the address of the job. The page may read whatever it likes, and nothing that can change something leaves while it opens. All that is stopped before the first gesture is of that page, because nothing else was there. So the history says «Page opened. Some parts may be missing: Pilot stopped what the page wanted to send by itself», and the bot does not call the job whole.

The page gets eight seconds to be all there and to stay still for a moment. Whole, still and the page that Pilot reads must be the same one, in the tab in front: when another takes its place meanwhile, the look at it begins anew. Both are asked for once more after the last look at what the page wanted to send, still within the eight seconds. If the time ends first, the history says «Page opened, but not fully loaded: the time ran out. Some parts may be missing.» When something was stopped as well, also later, before the first gesture, it says both.

What this costs:

- A page that asks for its content with a send, as many sites built like programs do, stays empty or half empty.
- A sign-in that the site renews as it opens is not renewed. The site may say that the session ended, also with a good one.
- A check that you are not a robot that starts by itself may keep the page closed.
- A visit counter at the site's own address is stopped, and the caveat about missing parts appears although nothing of use is missing.

When something was stopped and the page has nothing to press, no picture, no frame and fewer than thirty characters two seconds later, the job ends there. The bot says that the page stayed empty, that Pilot stopped something it wanted to send by itself, and that Pilot cannot work here. It does not say that the page needed it, because nobody knows. A page that is empty for another reason, also one that only wanted to count the visit in passing, does not get that sentence. A page with a menu and no content goes on, and the bot says what it did not find.

If Pilot cannot take hold of the browser, no page is opened at all. The browser begins with a page of its own, which in Google Chrome sends something to Google. Pilot empties that tab before the hold starts, so what it sent until then does not count as the job's. Its frames do not say that they go, so nobody waits for that. When it is not empty within three seconds, the job ends there and no address is asked for. All that is sent after that moment counts, whoever sends it. Once the browser was told to open an address, the site may have heard of it. When no answer comes, or the browser cannot say why it failed, the job ends as uncertain. It is told as not opened only when the browser says that it reached nobody, for example because the name does not exist.

A page that is not all there in time, or that goes on to another one until the time is over, is told apart from one where something was stopped. The page has to stay the same one, whole and quiet, for a moment within that time. When it does not, the bot says that it was still loading and that parts may be missing, never that Pilot stopped something, and it does not call the job whole.

Opening the first page took 0.7 to 0.9 seconds longer on our computer. About 2.8 seconds pass before an empty page is given up.

#### How a job ends

A page can try again by itself, so nothing is let go before the pages are closed. At the end of the job, after a no, at an expired card, or when a person touches the screen, Pilot first refuses the request that waits. Then it closes every page where something was stopped, with its frames and workers and those that Chromium itself would wake up later. Its scripts are turned off first, so that it cannot open one more tab meanwhile. What each of them sends as it goes away is stopped too, and Pilot waits until every one said that it is gone. Only then the browser is free again. A tab counts as closed only once the browser does not have it any more. When anything was stopped, the tabs that could send it in its place are closed too: every tab of the same site, every tab that opened a closed one or was opened by it, and every tab without an address of its own. A page can write a whole page into such an empty tab, and the browser then tells what that one sends as sent by the page that opened it. Tabs of other sites with no such link stay as they are, and so does an empty tab that is still of the same site as the page that opened it. When no other tab is left, Pilot opens an empty one.

At the end of the whole job the other tabs go too, with every worker of every site, while Pilot still holds the browser. What a page tries to send as it goes is stopped and told, and the job then ends as uncertain. Only a browser where nothing of any site is at work any more is let go. When one tab does not go, the end is not sure, the guard closes everything and nothing is kept.

The history then says that Pilot closed the page and why. What was written on it is lost, unless the site had saved it. If the browser does not confirm that a page is gone, nothing says that something did not leave: the outcome is uncertain.

Some sites leave a send in the browser for later, for example a message written while the network was down (Background Sync). While Pilot works none of them leaves and no new one is accepted. When Pilot closes a page of such a site, the older ones are deleted with it, and the history says so. Pilot knows that something was waiting, not what. The other ways to work with no page open, Background Fetch and periodic sync, are off in the browser or refused during the job.

#### Who holds the browser

One process on Pilot's computer holds the browser for the whole job, and a second one stands beside it as its guard. If the first one dies or says nothing for twenty seconds, the guard closes every tab, also one that looks empty, opens a new empty one, ends the part of the browser that talks to the network, and only then lets go. If that fails it ends the browser. If the guard cannot start or dies, Pilot presses nothing and closes everything itself. After that, the outcome is uncertain. When the computer has no memory left, it ends pages before these two processes.

Stop turns both computers off. In 40 repeated trials on the bot's computer, with something on hold each time, nothing left. The same trial with the protection weakened on purpose let nothing out either, so we cannot show which of the protections prevents it.

While a job is open, also while its card waits, the bot's other tools cannot act on the screen of its own computer, because the person is looking at Pilot's. They hear that Pilot is working, not a network error. They may still look. Another job of Pilot for the same bot hears the same, also when both had their yes: the first one goes on.

#### What stops working in the background

During a job a site cannot do these things. When a page looks half empty or says that it is offline, this is usually why, and the bot can say so:

- **A page that reads its content with a POST.** The content does not come until a person says yes, and on a page that just opened nobody is asked.
- **A sign-in that is renewed.** Many sites renew it with a request in the background. After a while the page can say that the session ended.
- **A draft that saves itself.** What is written is not saved until the send, and is lost when the page is closed.
- **A live connection.** New messages, prices and notifications stop. Most sites connect again by themselves after the job.

Everything is as before once the job is over, except for the pages that were closed.

#### One way out

Pilot's browser reaches the internet only through a small program beside it, the passage (`pilot_passage.py`). Each start of the browser has one of its own, which ends when that browser does, so windows that are closed and opened again leave none behind. At the latest it ends for sure with the computer of the job. It reads nothing of what a site says: it sees names, ports and whether a connection is open. It keeps two rules.

**A request goes out once.** Pilot lets an approved request go one time, and never tries again. That alone does not make it arrive one time: Chromium sends a request again by itself when the connection it went out on was already there and breaks before the answer. It does so for payments and messages too, up to once for each connection it still has, and tells neither the page nor Pilot. With an invented site that breaks the line the same message arrived up to seven times. So:

1. Right before an approved request goes, Pilot says so to the passage. From then on, when a connection that carried anything to a site breaks, whether the site or the browser ended it, the passage shuts that site: connections that are open carry nothing more to it, one that is just opening ends, what was waiting to be written is dropped, and new ones are refused before they start. The site is its name and port, so a second address of the same site is shut too. Nothing waits in line: what is refused is gone, and does not leave later. The last look before the request goes has three seconds, up to the moment the word that lets it go is written. Past it that word is not written, nothing leaves, and the job stops.
2. Only an answer opens that site again: the whole last one, or one that sends the browser on to a next step that may go. The first line of an answer is not enough. A shut site is never opened with something old in it. First the passage closes every connection to it, also one that is only read from, and every one that did not say yet where it goes. What waited there is dropped. Then the site is open again, and a next step is watched from that same moment, like the first one. When those connections do not close within a second, nothing passes any more. When a next step is refused or breaks off, nothing opens: the outcome is uncertain, the job ends, and its browser with it. A live connection of the page to that site is closed too, and the page has to open it anew.
   Until the last answer is all there, what else the page asks for waits, and another send with a yes neither leaves nor opens the site. Two things do not wait: the short question of a browser whether it may ask another address (`OPTIONS`), and, at the last look of a step, what the page only reads, also when the answer is not there yet. The outcome is uncertain then.
3. Pilot says «sent» only when the answer is all there. A connection that breaks, an answer that stops halfway, one the page gives up and a time that runs out are uncertain, never «sent» or «not sent», also when the site had said that all is well. The same goes for a browser, a Pilot or a passage that ends in the middle, also when only the word that the answer is there does not get through: then nothing passes any more, for the rest of that computer's life.
4. When the page repeats the very same send, also from a frame, from a worker or because the site sends it back to the same address, it is stopped before it leaves. The outcome is then uncertain, never «sent».

With the rule each of these arrived once, every time, and more than once without it, on Chrome and Chromium: a form, a request of a script in the two ways there are, one that outlives its page, and one that the site sends on, to itself or to another site. The site can still handle one request twice, and Pilot cannot know that.

**No address of a private network.** The passage looks up each name by itself and connects to the very address it checked, so a name that changes its address afterwards gains nothing. It refuses this computer, private and local networks, the internal services of a hosting provider, and the same written as IPv6. That holds for every connection, also when a site sends the browser on.

The browser has no other way out in ordinary use: it is started without QUIC, and WebRTC sends nothing beside the passage. It speaks HTTP/1.1 only, so that one broken line is one request. Before the first page Pilot reads that back from the browser that is really open. Anything else, and no page opens.

What the way out does not do:

- **It is no wall around the computer.** It holds for the browser as it is meant to work. A page that breaks into the browser and runs its own program there could go around it, to every address the server reaches. A firewall on the server would stop that. It is not part of Pilot yet.
- **It does not know the server's own public address.** That one looks like any other on the internet.
- **Sites with six live connections.** A browser opens at most six connections to one site. When a page keeps that many open for live updates, an approved request never gets one. It does not arrive, but Pilot cannot tell: the outcome is uncertain and the job ends. Connections of the WebSocket kind do not count.
- **Data sent as a stream.** A page that sends while it is still making the data needs HTTP/2. Here the request is stopped, and the page gets an error.
- **Large files.** The files in the fields of one message may hold 4 MB together. With more, Pilot says that they are too large before anyone is asked, and nothing leaves. A file that a script of the page makes by itself is not counted: Pilot stops that request.
- **An answer that does not end.** Pilot waits up to thirteen seconds for the end of an answer. A site that goes on writing longer, that answers with a file to download, or whose page stops listening ends uncertain, though it may have taken the message. So does one that does not let the page read its answer, on another address of its own.
- **A proxy for the bots' browsers** (`SANDBOX_COMPUTER_BROWSER_PROXY_PAC_URL`) is not used by Pilot.

If the site does not answer, answers with an error, or the server restarts in the middle, the outcome is uncertain: the job ends, nothing is sent again, and the bot says that it does not know. For a day, a new card for the same site says that an earlier send may already have gone out.

How many yeses 32 ordinary shapes of a request need. They are invented, written from how such sites are usually made and never tried on a real one, so this shows the rule and says nothing of how often it asks in practice.

| Yeses                                      | Shapes                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One (11)                                   | Contact form: plain, with a token, WordPress without a script, Rails, ASP.NET. An order in steps, a booking, a blog comment, classic web mail. A contact form a script sends to the form's own address, in parts or as JSON                                                                                                                                                                                                                                  |
| Two (18)                                   | WordPress with a script. A contact form with a robot check, or with its source and page. Mail sent by a script: plain, with an identifier and the time, as text and HTML, with an access key in a header, with the mailbox number in the address, JMAP. GraphQL. A chat with a random number. Rich text in pieces or as a tree. A cart, an order with a total the script works out, a ticket with a priority, a change to a profile, a calendar event in UTC |
| Two, and only the first request leaves (2) | Mail that is saved first and sent after: the draft is saved, the message is not sent. A site that counts the send with a request of its own right after it: the message leaves, the count does not                                                                                                                                                                                                                                                           |
| Never (1)                                  | Data packed or encrypted by the page                                                                                                                                                                                                                                                                                                                                                                                                                         |

### The history of a job

Under the last message of a job, one line opens the list of what Pilot did: time, site, action, result, and who said yes and when. It holds no password, picture, code or text written in a field, only the name of the control. It is read through the chat, so whoever may read the chat sees it and nobody else, also in Reserved chats and for guests, and it goes away with the chat.

The results do not promise more than Pilot saw. When one part of an outcome is uncertain, all of it is: one rule, for every kind of step. «Done on the page» says that the page got the click, the key or the text, not that a message was delivered. «The message left once, and the site answered» needs a last answer of the site that is not an error, as told above. «Stopped before leaving» is for something the page did try to send. «Expired without an answer» and «The page changed before the yes» are for a request that surely did not leave, because the browser confirmed it. When something more was stopped after an action, its line says so and is uncertain, except for the page of a link as told above. Two lines tell what the end of the job did: a page that was closed, and older sends of the site that were deleted. «Asked before doing it» says that Pilot pressed nothing: the page keeps a connection open that nobody can see into, so a person was asked first.

### What Pilot does not recognize

- A site that gives a payment or a deletion a harmless name, such as «Apri», when it needs no form and no request that changes something: for example a plain link to a page that acts just by being opened.
- A site that calls a payment «Avanti»: Pilot asks, but the card cannot say that it is a payment.
- What an empty tab sends that a page wrote before Pilot was there, when that page has gone on to another site since. The browser asks nobody about it. Pilot sees it leave, stops, and says that the outcome is uncertain. In a browser of its own, that is empty when the job starts, no such tab is there.
- What was stopped on a page that stays open, such as a visit counter of another company, may leave once the job is over. Pilot could read it and found nothing of the job in it. It does not find a text shorter than four characters, one that the page scrambled, turned into a fingerprint, translated or cut into pieces shorter than twelve, or one in a code of up to 128 characters that does not read as text. Such a request can also do something on its own, for example on another site that no card named.
- Sites that load more with a request that can change something (POST) as the page is scrolled. Pilot cannot tell it from a send, so it asks at every scroll that does so.
- A page that says only inside itself, without sending the browser on, that the message was not taken or that one must sign in again. The site did answer, and the history says no more than that.
- A site that keeps the unsent message in its own storage and sends it the next time one of its pages is opened, after the job. Pilot closes the page and its workers, and does not empty what the site saved.
- What the site made of a request let out after a yes. Pilot says that the request left once and that the site answered, never that the message was sent. A site that needs a second request to finish does not get it.
- A push notification that wakes a site's worker during a job. What the worker then sends is held when Chrome's own test event wakes it. A real one, from a push service, was not tried.
- Whether the site accepted what left on a connection. After a yes to the press, the outcome only says that nothing broke while Pilot looked.
- A request of a shared worker cannot always be held. Pilot sees that it left, stops the job and says so.
- The technical reports that Chromium itself sends to a site that asks for them (`Reporting-Endpoints`).
- What a request that only reads tells a site, also another one: a picture, data that a script fetches, a frame, or an address without a question mark.
- A download that a script starts by opening an address. The file goes to the bot like any other.
- A saved login where the name comes on one page and the password on the next, where the page scrambles the password itself before it sends it, or where the form is in a frame, in a closed part of the page or made for files. A password field that becomes readable while Pilot writes ends the same way. All of these go to the person.
- A site that says the password back later, on another page. Pilot covers the words it knows in what it reads, but not in a picture.
- A real key made only of letters that happens to read like words, or a short one made only of digits. On 20,000 invented keys of each kind, none of the usual long ones passed, and at most 2 in 1,000 of those with eight letters: the card then shows it to the person. A key under an ordinary name is shown as a code, as any value is.
- Readable words in a language whose pairs of letters are unusual in Italian, English, German, French, Spanish and Portuguese, under the name of a key: they are hidden, and the card says so.
- What a code stands for. The card shows it, not what the site does with it. A hostile page can put a meaning in a code, in a cookie, in something it names like an access key, or in the name it gives to a value of the draft when that name is an ordinary one.
- What a frame of another site or a tab the gesture opened tries to send. It is stopped, but there is no card for it: the job ends.
- A request to another address of the site leaves with the cookies the browser has for it, also when the page had asked to leave them out.
- In a draft, some sites cannot be used at all: data packed by the page, a text whose pieces cannot be put together for certain, a date in words that travels as a number. Pilot stops and leaves the send to the person.
- In a plain form that leaves at the first yes, a file on the computer's disk is compared by its name while it leaves, not by its content.
- Pilot's process and its guard killed in the same moment while a request is on hold, which on their own computer only its owner or a fault can do: Chromium then lets that request go. One of the two is always enough. Stop, a lost line and an error of Pilot's own do not end this way.
- A message that a site sends only on a connection it keeps open, as many chats do. Nobody can read there whether it is the one on the card, so a yes to a message never lets it go from the page of the message: Pilot stops it and leaves the send to the person.
- The words a page gives as the reason when it closes a WebSocket, and what an `EventSource` tells a site in its address, which is a request that only reads. What was in line to leave before the gesture leaves too.
- A message between two tabs of a site (`BroadcastChannel`) can get lost while Pilot judges a call of one of them. Nothing leaves because of it.
- After a yes to a connection, messages of the other tabs on WebRTC that no function of theirs sends at that moment, such as one from a timer. Without that yes Chromium's own count shows them.
- What is said on a WebTransport that is open already. Pilot asks before every press on such a page. When a message was to be sent and was not seen to leave, the outcome is uncertain.
- Card numbers written in the text of a page: they are left out of the final text, but they can be seen in the picture.

And where it asks more than needed:

- A site that counts visits or clicks at its own address: a card at every click that is counted. When it counts in passing (`sendBeacon`), there is no card: the count is stopped, that click is uncertain, also when it was on a link, and the page is closed at the end of the job.
- A visit counter of another company that also tells the address of the page, as most do, when that address holds a text of the job. Example: Pilot searches for «Paola Bianchi», the results are at an address with those words, and the counter there passes them on: the outcome of that click is uncertain, and the page is closed at the end of the job. The same goes for a counter that packs what it says.
- Links with a name of their own, such as a customer or a product. On 58 invented links of three sites Pilot asks for 18, and asked for 5 before this rule.
- A button whose script opens an address with a question mark, a reload of one, or a step back to one.
- Many sites search, or load their next page, in the background with a request that looks like a change. Pilot cannot tell it from one, so it asks each time: a search with a few pages of results can need nine or ten yeses. After the yes the page gets its answer and goes on. A site that saves while one writes asks as well.
- A page that sends something by itself all the time makes Pilot ask at any gesture, because nobody can tell whose request it is. A tab of the same site in the background counts too.
- A page that writes all the time on a connection it keeps open, such as a chat that says every second that it is there, makes Pilot ask, and open the page again, at nearly every press. There is no exception for regular beats: a message can look like one.
- A tab that was open already and talks on its connection while Pilot presses in another one: Pilot closes that connection. The tab stays, and most sites connect again by themselves. Ending only the call was not enough: just then a message of the pressed page could leave without a question.
- After a yes to a connection the page is opened again, so what was typed on it and not saved is lost. A page that comes back with other words, such as a new message in a list, ends the job.
- A WebRTC call that the gesture begins in a tab it just opened cannot be taken back: the outcome is uncertain.
- Pages that load their content with a request that looks like a change, right after a link, stay without it, and they are closed when the job ends. The history says that the page opened and that parts may be missing, or that the click is uncertain when one of the points above was not seen. A link that needed a yes, such as one with the name of a customer or to another site, ends the job there. The same goes for a new page that greets its server on a live connection, as chats and price lists do.
- Pages that change all the time around a control: Pilot asks again, then gives up.
- A page that is not done within the time above although nothing was wrong: a worker that computes for long, a frame that rewrites itself as the link is followed, a computer with too much to do. The outcome is then uncertain.

What a page can send with as it goes away, and what happens to it:

| Way                                                                                                        | What Pilot does                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `beforeunload`, `pageswap`, `pagehide`, `visibilitychange`, `unload`, with `fetch`, `sendBeacon` or a form | Held. Uncertain when the page stays busy for more than three seconds                                                                    |
| The same, listened to only during or after the gesture                                                     | Never runs                                                                                                                              |
| `freeze`, and a page that wakes up again with Back                                                         | Cannot happen: no page is kept                                                                                                          |
| `fetchLater`                                                                                               | Cannot happen: switched off                                                                                                             |
| A timer or a promise of the page that is gone                                                              | Never runs                                                                                                                              |
| A worker of the page                                                                                       | Waited for, then held                                                                                                                   |
| A shared worker                                                                                            | Waited for, then held, or uncertain when it could not be held                                                                           |
| A service worker                                                                                           | Waited for, then ended together with its request. It starts again when the site needs it                                                |
| A service worker that is asleep                                                                            | Not waited for: it sends nothing. Its requests are held as soon as it wakes                                                             |
| A frame, also of another site, sandboxed, or taken out of the page                                         | As a page of its own                                                                                                                    |
| A tab behind or one the gesture closes                                                                     | As a page of its own                                                                                                                    |
| WebSocket, WebRTC and WebTransport, when a script of the page opens one or speaks on it                    | Held at the call itself. The page is closed when the job ends. After a yes to a card that says so, the page is opened and pressed again |
| The same, when the browser makes the call by itself, for example a timer on the `send` function alone      | Leaves, and the outcome is uncertain                                                                                                    |
| Reports of Chromium itself                                                                                 | Not held                                                                                                                                |

### Compare Pilot with the ordinary tools

`pnpm secondfire:measure-pilot` runs three invented jobs, three times each, with Pilot and with the bot's ordinary tools: 18 jobs, one at a time, on the same bot and pages, with the first of the two changing each time. It checks each result against what the site saw and publishes every job. Work time leaves out the time a question waited.

Alone, it starts a local installation whose model plays a part, to weigh Pilot's own pieces. The numbers do not compare the two ways, because that model never hesitates and the ordinary page tools are played too. Set `SECONDFIRE_FREEFALL_WORKER` and `SECONDFIRE_PILOT_CHROMIUM`.

With `--server`, `--bot`, `--exec "ssh <server>"` and `--address <ip>` it puts the pages on a machine that both the bot's computer and Pilot's reach at that address, and uses a real installation and the bot's saved model, and spends its usage. Turn Pilot on for that bot first and accept who receives the images of Pilot's screen: the command never accepts anyone new. It says yes only to cards of its own invented pages, at most eight for each job, and puts Pilot's switch back as it was. Put the session cookie in `SECONDFIRE_MEASURE_COOKIE`; it is never printed. Use a test bot with nothing else to do: the jobs stay in its chat.

### Try whole jobs on the real computer

`RUN_PILOT_COMPUTER_DOCKER=1 SECONDFIRE_PILOT_SITES="11.77.7.7 11.77.7.8" pnpm exec vitest run packages/testkit/src/computers/secondfire-pilot.docker.test.ts` runs whole jobs with the product, PostgreSQL, the supervisor, the built computer image (`pnpm sandbox:build`) and the packaged Freefall (`SECONDFIRE_FREEFALL_WORKER`). Only the model and the site are invented. Pilot opens no private address, so the invented sites need two that look public, which this machine has only for the test: `sudo ip address add 11.77.7.7/32 dev lo`, and the same for the other. Take them away afterwards. One job sends a form after its card, one has a hidden send held and refused, one the same on a connection, one is stopped half way. One loses the process that holds the browser while a request waits, and one is stopped just then: the site gets nothing, and the next job works. One is stopped while Pilot's computer starts, one at the sign-in and one during the send; one waits in vain for an answer while its page goes on writing in another tab, and one loses the supervisor. In one, commands of the bot look for Pilot's ports, end every browser they find and fill the memory: they reach nothing, and the message leaves once, after its yes. After each test none of Pilot's computers is left. Three write a message on an invented mail that needs a sign-in: one sends it once and then looks for the password in everything the model was sent, every table, the logs and the files of the bot's computer; one has its recipient changed by the page after the yes; one has the line cut after the message left. GitHub runs it in **Docker computer replay**.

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

Changes in [0.5.0](https://github.com/walidboulanouar/freefall/releases/tag/v0.5.0) and [0.6.0](https://github.com/walidboulanouar/freefall/releases/tag/v0.6.0):

- The private session refuses model escalation and native tool batches before starting the server. A plan can still contain several lines. Each gesture goes to the worker in order. A question ends that session at the proposed gesture. A refusal discards the rest of the group. Shortcuts use the same executor.
- After the first plan Freefall can send one earlier text description of the controls and its earlier reply, followed by the current image and changes. The model needs that pair to identify unchanged controls. The bridge preserves the roles for this call only and starts a fresh plan with no previous approvals. It refuses history on a safety check. The earlier texts can therefore reach the same model again and count toward input usage. They stay out of chat, logs and telemetry.
- Freefall now catches more destructive labels, including Polish “Usun konto” without the accent. Even a low risk score leaves that choice to the person. The ten-second countdown and Talk key belong to the standalone app. The v1 server still sends a 60-second confirmation request. The one-button client checks that exact value and the approved command. The worker's original deadline still applies.
- The standalone app and CLI stay closed. There is no whole-screen consent to store or reuse. The clients supply their own crops and never offer native OCR or accessibility queries. Native waits, click checks and save checks get no access to the host. A planner's words still stay out of chat and logs.
- The bridge still sends images and text to the selected model only. No new destination or persistent file is needed. The engine's acting lock stays in its temporary home. The protocol is still v1 with optional fields. Both Python locks, the MIT license and the official Mac interpreter (3.13.18) are unchanged.

Retained from 0.4.0:

- Before the first plan the engine asks the model about the press it expects, and drops that question when the plan says something else. The bridge took any dropped check for a lost one and ended the session. It now lets that one go and gives it no value: see [the model bridge](#model-bridge). This costs at most two more calls a session.
- In a turn that also acts, the engine no longer sends what the model says as `say`. Pilot takes from the command itself only whether it is a question. The words go no further, whatever the ending: the model reads every page on the way, and nothing tells which words are private. A result kept by an earlier version loses them when it is read again: from the job itself, from a turn that waited for a yes, and from a finished turn, also with Pilot off.
- So an answer reaches the chat only through the text of the last page, up to 12,000 characters. Four kinds of answer are lost, and need fields that the server checks before Pilot is turned on: words inside an image or a canvas (a photo that says «closed»), words of a page on the way (which of two products, each on its own page, is available), words after the first 12,000 characters (the last row of a long table), and any answer when the last page cannot be read (it changed or closed as the job ended). The report says that the answer was not found on the last page, that its text was cut or that it could not be read, never that the answer does not exist. The browser says that it cut the text, before anything is hidden in it.
- A text that the engine hides from the check, such as a number shaped like a payment card, is never written by Pilot and never shown on a card: the person writes it. Two such texts look the same to the model, so its yes tells nothing of either.
- The card says in Secondfire's words why the engine asks: what the click may be part of, or that its own check sees a risk. A reason that is not one of those known stops the job.
- No card asks about a click on a control without a readable name, whoever stopped the click: the engine, Secondfire's own rules, or the hold on what the page then tried to send. Enter and Space on such a control count as a click. The job stops. A saved login is asked about by its site and title. Text for a field without a name, and Enter in one, still ask.
- When the job ends with a question, the report holds one of Secondfire's as fixed fields (`act`, `task`, `question`), about the task of the card. The bot's model asks it in the chat, in the person's language.
- The one-button client accepts two more reasons, for the approved button only: a name in a language the offline check cannot read, and a button that empties a bin. Any other wording still stops the session.
- The new default model of the engine never applies: each session names its own endpoint and model, and refuses to start without the bridge's token. The Drive question, its keyboard and mouse access, the warm-up of the model connection, the step read-back and the outside decision service need a capability or a setting that these sessions never declare.
- The wire format stays at v1. License, runtime dependencies and the Python version of the official Mac package are unchanged.

Retained from 0.3.2:

- A low score no longer clears “Invia modulo” or a generic Continue button in a recognized charge dialog. Pilot forwards the proposed gesture to the existing card. The one-button client has only the button name and crop. It cannot infer an amount outside that crop.
- A click without an element table may ask after typing or during a payment task. A reported button focus can make typed spaces or line breaks ask too. Pilot checks the exact gesture against the page before asking.
- Native power and session controls and system permission dialogs require an explicit task and a separate confirmation. An unrelated task gets a refusal. These controls are outside the managed page and the personal test document. Pasting into passwords or card fields also asks upstream. Pilot still cannot paste.
- The wire format stays at v1. The Mac Drive focus check concerns the native upstream client. Secondfire uses background sessions and its own page checks. No change to runtime dependencies, license or network destinations.

Retained from 0.3.1:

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

## Nightly update

Off by default. It changes only the Freefall that plans Pilot's work in the worker, never a file of Freefall and never our clients. The computer image keeps its own copy for the offline demonstration.

**What it follows.** One file with one line, kept by whoever reviews releases: `vX.Y.Z <revision> <SHA-256 of the source archive>`. A line with the version alone asks for no change when the image already has it, and is refused when it names a newer one, since there is nothing to check the download against. Write the line only after the review of [Compare and upgrade](#compare-and-upgrade).

**What one run does.**

1. It downloads the official source of that revision and refuses it unless the SHA-256 is the recorded one, before anything in it is read.
2. It puts the unchanged engine sources beside the libraries of the image, in a folder of its own. Nothing is installed: a release that locks other libraries waits for the next full install.
3. It runs the offline session tests of our clients against it. When they fail, nothing of that release is kept and the previous one stays.
4. It switches new sessions to it only while no Pilot job is open, and no job can begin during the switch. With a job open it changes nothing and tries again at the next run. A session keeps the folder it started with.

`status` shows what new sessions start. `rollback` returns to the release before, also only while no job is open, and the nightly run then leaves the followed line alone until it changes. After an upgrade of Secondfire whose image is as new, the image's release is used.

**Turn it on.** This needs the owner's yes. Install an image that has this mechanism, then add `apps/secondfire/docker-compose.freefall-update.yml` to the compose files, set `SECONDFIRE_FREEFALL_FOLLOWED_FILE` and recreate the worker. Schedule once a night, on the host, with the same compose files:

```sh
docker compose <the same -f files> --profile freefall-update run --rm freefall-update
docker compose <the same -f files> --profile freefall-update run --rm freefall-update rollback
```

A run ends with `current`, `image_newer`, `held`, `activated` or `rolled_back` and status zero. `waiting` and every refusal end with status one. To turn it off, remove the schedule and the compose file and recreate the worker: the image's release is used again.

The worker mounts the releases read-only. Only this one-off container writes them, and only it has a way out to download them. Tests: `pnpm exec vitest run packages/adapters/src/runs/tools/freefall/engine-releases.test.ts`, `tests/test_release.py` in the **Freefall navigation** check, and the switch against a real Pilot job in `secondfire-pilot-work.postgres.test.ts`.

**Freefall 0.4.0, tried on 29 December 2026**, does not pass: when a job ends it now also sends the words it said, which the session client does not expect. The mechanism keeps 0.3.2. The client needs adapting before 0.4.0 can be followed.
