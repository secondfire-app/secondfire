# Web notifications

The browser can receive a question, confirmation or task completion after the tab closes. No native signing account is involved. HTTPS and a browser with service workers and Push API support are required.

## Server setup

1. Deploy the additive migration `20270317000000_web_push` with the normal update. The API and worker both need the settings below.
2. On a trusted machine, run `node scripts/secondfire/web-push-keys.mjs /secure/path/web-push.env` with a **new file outside the repository**. The command creates it with mode 0600, refuses to overwrite a file and prints no keys.
3. In a private editor, set `WEB_PUSH_CONTACT` in that file to a monitored `mailto:` address or an HTTPS contact page. Supply it with `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` through the server's private Compose environment. Keep the same pair across restarts. Never put the private key in a browser build, support request or log.
4. Recreate the API and worker with the same settings. Only the public key goes to the browser. Missing keys or contact hide the setting. Removing them from both processes and restarting stops new sends. After changing keys, turn notifications off and on again on each device.
5. Allow outgoing HTTPS through the standard checked transport to Apple Web Push, Google FCM, Mozilla Push or Windows notification endpoints as needed. Redirects and private destinations are refused. No inbound push port is needed.

## On a device

On iPhone, open the site in Safari, tap Share, choose Add to Home Screen and launch the new icon. Sign in there. In Settings, General, under **Web notifications**, choose **Enable**, grant permission and send a test. If blocked, allow notifications for the installed site in device settings and reopen it. On a computer or Android, use the same setting in a supported browser. **Turn off** affects this browser only.

![iPhone Home Screen guidance](web-push/iphone-light.png)
![Active on phone](web-push/active-light.png)
![Permission denied](web-push/denied-dark.png)
![Desktop controls](web-push/desktop-dark.png)

## Delivery and rollback

- The server shares the recipient, mute and read decisions with phone alerts. A service may retain a question or confirmation for up to four hours, capped by its own deadline, and a completion for one hour.
- The first send starts in the background. An opaque job ID covers interruption. Temporary failures get up to two retries within the deadline, respecting Retry-After. Every attempt rechecks access and the card. Recording acceptance ends retries. If the process dies after acceptance but before saving it, the backup can send twice. A lost response has the same risk. The topic and tag replace the same card.
- Before displaying a question, the browser checks its opaque ID with the signed-in server. A closed request shows “Request closed” silently where supported. Safari requires a visible alert. After 1.8 seconds without a response the original label is used. Already accepted pushes cannot be withdrawn at logout.
- The encrypted payload contains a localized label, internal path, tag, optional badge and sound preference. Urgent alerts add the opaque ID and neutral label. No chat text is sent. Browsers cannot reliably match native installations. Enabling both may give two alerts. Colleague messages and memory suggestions keep their page alerts. The live page cannot detect a later service failure for a covered alert.
- The existing shell worker at `/sw.js` remains unchanged. The separate `/web-push/worker.js` registration only covers `/web-push/`. It has no fetch handler and never caches pages, code or API responses.
- The server keeps up to ten encrypted subscriptions per account, one per session. Password changes carry registration to a valid replacement session. Sign-out revokes it. A different account cannot claim an endpoint with a live session. Every send requires current Space membership. Returning to 0.43.0 follows [the normal procedure](update-and-return.md). The old server ignores the additional tables and sends no web pushes. Old clients never register. A newer client hides the control if the server lacks the method.
