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
![Desktop controls](web-push/desktop-dark.png)

## Delivery and rollback

- The same recipient, mute and read decisions apply as for phone alerts. An urgent card is checked before each attempt. A push service can retain it for up to 20 seconds, or 60 for a completion. A notification already accepted cannot be recalled after an answer or logout. Safari requires a visible notification for each push. The topic and notification tag replace a repeat of the same card.
- The encrypted payload has a localized title, internal path, replacement tag, badge count when available and sound preference. It contains no chat text. A browser subscription cannot reliably be matched to a native installation. Enabling both on one phone may give two alerts.
- The existing shell worker at `/sw.js` remains unchanged. The separate `/web-push/worker.js` registration only covers `/web-push/`. It has no fetch handler and never caches pages, code or API responses.
- The server keeps up to ten encrypted subscriptions per account, one per session. A replacement login must opt in again. Removed sessions and users cascade. Every send requires current Space membership. Returning to 0.43.0 follows [the normal procedure](update-and-return.md). The old server ignores the additional table and sends no web pushes. Old clients never register. A newer client hides the control if the server lacks the method.
