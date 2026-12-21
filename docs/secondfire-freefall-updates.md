# Freefall navigation pilot and upgrades

The [upstream release](https://github.com/walidboulanouar/freefall/releases/latest) supplies the Python server, Capturer, model client, planner loop, command queue and structured safety decisions. Keep those sources unchanged. The worker starts a fresh private session over a socket pair. The browser remains the only executor. The previous offline demonstration and personal computer flow remain separate.

## Isolated setup

Use the [dedicated computer enrollment](secondfire-freefall.md) with a test operator, an isolated worker and a test site. Build the computer, supervisor and Secondfire server image together. The computer image includes the navigation client and its dependencies. The generated server Dockerfile also stages the [worker bundle](../infra/sandboxes/computer/secondfire-freefall/worker.Dockerfile) under `/opt/secondfire-freefall` for Linux x64 and Arm64. It contains the private interpreter, verified dependencies and notices. Only the server worker starts the planner. The browser has no connection to the model.

Select a locally served vision model in the shared model settings. The run must actually use that model. The pilot supports only a keyless, loopback, OpenAI-compatible chat completions endpoint in the worker's network namespace. Use a dedicated endpoint without prompt logging, cross-user history or outbound routing. Freefall uses that same model for planning and structured safety checks. Missing support stops the route.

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

Ask for up to eight distinct visible sections in order. A snapshot provides top-level references. Freefall receives only crops of the requested controls and their enrolled labels. Each complete, safety-cleared element press must match the next requested reference. Secondfire rechecks the run, assignment, lease, grant, page and action before it scrolls the heading into view. It never clicks through to a site's handler. Arbitrary URLs, buttons, forms, keyboard input, downloads, coordinate clicks and unrelated computer tools are outside this mode. Stop, changes to the document, loss of focus, human input, expiry or an uncertain result end the route. A Secondfire approval pause closes the planner and drops the remaining commands. Only the displayed action can resume once. Check that the second of three sections needs approval after a grant is withdrawn. Confirm just that section, then repeat with Stop, expiry, a changed list and a same-origin redirect. No third section should open. A Freefall confirmation summary alone cannot prove the full command, so the client stops.

This is a test of a controlled document. An arbitrary application can run its own code even on scroll. Do not infer read-only access from a label or use this as a write barrier for live business data. A real application requires an independently enforced read-only account, review of its navigation and an isolated trial. The document mode does not support generic scripted menus, frames or canvas controls.

## Remote desktop on a canvas

Keep this mode disabled until the application owner has verified a dedicated read-only account. A click on a painted control can have side effects. Only the application can enforce account permissions. Use a clean, dedicated browser profile without existing sessions. Never put usernames, passwords or customer information in configuration or titles.

Start an interactive owner run. Scheduled routines cannot use this mode. Use the same isolated worker and local vision model described above. Set the exact HTTPS origin in `site` and add the following field to one operator, space and bot assignment on both API and worker. Omit `navigation` and `deviceId`.

```json
{
  "screen": {
    "readOnlyLogin": {
      "name": "demo",
      "credentialId": "saved-1",
      "savedAt": "2026-01-01T00:00:00.000Z"
    },
    "titles": ["Lobby", "Library", "Index"],
    "maxSeconds": 45,
    "forbiddenKeys": ["home", "F10", "ctrl+s"]
  }
}
```

By setting `readOnlyLogin`, the operator certifies the remote permissions. Use the saved login name, vault item ID and exact UTC `updatedAt` timestamp with milliseconds. Assign the login to this bot and space for that origin. Recheck permissions before updating a changed pin. Missing, replaced or disabled logins stop the route.

1. Request the saved login using a single `browser_act` action such as `{"kind":"fill_secret","field":"login","secret":"demo","site":"https://login.example.test/"}`. Confirm the login separately. The protected HTML form must submit a native POST and open the desktop in the same tab and origin within six seconds. A previously open desktop cannot start a session.
2. Use `browser_snapshot` for the configured destinations. These references stand for goals. The bot receives no page text. Ask for one destination with `browser_act`, for example `{"kind":"click","ref":"e3"}`. Review the site, destination, allowed screens and duration. Confirm once for this route. Standing grants do not apply.
3. Freefall receives canvas images in memory until the destination or Stop. List every permitted tab title exactly, including the starting screen (2–16 titles). A change invalidates commands from the previous title. Losing focus, human input, navigation, a title outside the list, revoked access, an uncertain result or a Freefall safety challenge stops execution. Start again with a fresh login. The session lasts at most 32 gestures and 1–90 seconds (default 60), subject to approval expiry.

The helper needs one fully visible top-level canvas with readable pixels, stable geometry and no form fields or frames. It sends synthetic mouse and keyboard events to that canvas only. Applications requiring trusted input, a different login flow or native windows need separate review. Only single left clicks, arrows, Home, End, Page Up, Page Down, Tab and Escape are supported. Add restrictions using `left`, `right`, `up`, `down`, `home`, `end`, `pageup`, `pagedown`, `tab` or `esc`. Text, Enter, shortcuts, function keys and deletion are always blocked. The bot cannot use other tools.

Run `node packages/testkit/secondfire-login.mjs local` with Chromium and the pinned Freefall dependencies on the Python path. The offline fixture compares restarting the official planner per gesture with keeping one planner for the same two gestures. It uses scripted local model responses. Timings exclude login, human approval and real inference. The runtime logs only the mode, elapsed milliseconds and count.

## Compare and upgrade

The GitHub **Freefall navigation** check builds the server's runtime stage and runs its protocol, notice and Chromium tests on invented data. The adapter tests exercise the approval gate and stored effect replay. The update script prints `FREEFALL_UPDATE_AVAILABLE=yes` or `FREEFALL_UPDATE_AVAILABLE=no` for a recognized release. Missing status means unknown. Also check the exit code. Only a verified pin with passing tests exits zero.

1. Run `python3 -B infra/sandboxes/computer/secondfire-freefall/check_release.py` from a disposable checkout with Python 3.13 and the current locked dependencies available. It compares the latest stable GitHub tag and commit to the single `VERSION, REVISION, DIGEST` line in [stage.py](../infra/sandboxes/computer/secondfire-freefall/stage.py). It verifies the archive and runs the session tests against that release in a temporary directory.
2. On a new release, review the upstream changes and independently verify the commit and archive SHA-256. Run the same command with `--reviewed-sha256 <digest>` in an isolated environment without credentials. A different pin stays red even when the candidate tests pass. A changed archive for the current pin also fails. Never disable verification. Check the dependency locks, licenses, protocol, owner proof, capture bounds, model destination, logging, command ordering, confirmation and cancellation semantics. Submit engine changes upstream. Adapt only the external client.
3. Update the single pin, refresh the notice references, rebuild every affected package and re-run the check. Run `node --test packages/testkit/secondfire-navigation.mjs` with that Freefall on the Python path and Playwright Chromium available. Run the existing approval, host, supervisor, packaged notice and desktop checks in the isolated test guide. Verify a real local vision model and Stop in a dedicated test deployment before enabling it.
4. The local browser comparison replays streamed model responses over loopback. It measures the official engine and browser boundary, including session startup, without inference, Docker transport, database checks or human wait time. Compare the same route with both settings in the deployment. Worker log entries named `freefall.navigation` contain mode, verified count and elapsed milliseconds only. The first interval begins at route start. Later intervals begin at the preceding verified action. Compare only completed routes with the same count.
