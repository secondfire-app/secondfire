# Freefall navigation pilot and upgrades

The [upstream release](https://github.com/walidboulanouar/freefall/releases/latest) supplies the Python server, Capturer, model client, planner loop, command queue and structured safety decisions. Keep those sources unchanged. The worker starts a fresh private session over a socket pair. The browser remains the only executor. The previous offline demonstration and personal computer flow remain separate.

## Isolated setup

Use the [dedicated computer enrollment](secondfire-freefall.md) with a test operator, an isolated worker and a test site. Keep connectors and paid requests disabled. Build the computer and supervisor together. For the worker image, run the following at build time with Python 3.13, substituting `linux-arm64` for `linux-x64` on Arm. Ship the whole resulting directory read-only at that same path, including the interpreter and notices.

```sh
python3 -I -B apps/desktop/freefall/desktop.py /opt/secondfire-freefall linux-x64 --worker
```

Select a locally served vision model in the shared model settings. The run must actually use that model. The pilot supports only a keyless, loopback, OpenAI-compatible chat completions endpoint in the worker's network namespace. Use a dedicated endpoint without prompt logging, cross-user history or outbound routing. Freefall uses that same model for planning and structured safety checks. Missing support stops the route.

Add this field to one bot's entry in `SECONDFIRE_FREEFALL_TARGETS` on the API and worker.

```json
{
  "navigation": {
    "continuous": true,
    "sections": [
      { "id": "Alpha", "label": "Alpha" },
      { "id": "Beta", "label": "Beta" },
      { "id": "Gamma", "label": "Gamma" }
    ]
  }
}
```

Omit `continuous` or set it to false to keep navigation restrictions and start a fresh Freefall session for each section. Omitting `navigation` returns to the previous enrollment behavior, including the separate login flow. Stop active runs before changing configuration. Do not mix worker versions.

Open the reviewed test document manually. Its only `main[data-secondfire-company]` and visible `h1` identify the assigned company. Keep the header and menu fixed. Each requested link in the single `nav` must point to a unique same-page `section` by fragment. Its plain label must match the configured label and section's only `h2`. The [offline example](../packages/testkit/secondfire-navigation.mjs) covers a menu item, tab and link.

Ask for up to eight distinct visible sections in order. A snapshot provides top-level references. Freefall receives only crops of the requested controls and their enrolled labels. Each complete, safety-cleared element press must match the next requested reference. Secondfire rechecks the run, assignment, lease, grant, page and action before it scrolls the heading into view. It never clicks through to a site's handler. Arbitrary URLs, buttons, forms, keyboard input, downloads, coordinate clicks and unrelated computer tools are outside this mode. Stop, changes to the document, loss of focus, human input, expiry or an uncertain result end the route. A Secondfire approval pause drops the remaining commands. Only the displayed action can resume. A Freefall confirmation summary alone cannot prove the full command, so the client stops.

This is a test of a controlled document. An arbitrary application can run its own code even on scroll. Do not infer read-only access from a label or use this as a write barrier for live business data. A real application requires an independently enforced read-only account, review of its navigation and an isolated trial. The pilot does not support generic scripted menus, frames or canvas controls.

## Compare and upgrade

1. Run `python3 -B infra/sandboxes/computer/secondfire-freefall/check_release.py` from a disposable checkout with Python 3.13 and the current locked dependencies available. It compares the latest stable GitHub tag and commit to the single `VERSION, REVISION, DIGEST` line in [stage.py](../infra/sandboxes/computer/secondfire-freefall/stage.py). It verifies the archive and runs the session tests against that release in a temporary directory.
2. On a new release, review the upstream changes and independently verify the commit and archive SHA-256. Run the same command with `--reviewed-sha256 <digest>` in an isolated environment without credentials. A different pin stays red even when the candidate tests pass. A changed archive for the current pin also fails. Never disable verification. Check the dependency locks, licenses, protocol, owner proof, capture bounds, model destination, logging, command ordering, confirmation and cancellation semantics. Submit engine changes upstream. Adapt only the external client.
3. Update the single pin, refresh the notice references, rebuild every affected package and re-run the check. Run `node --test packages/testkit/secondfire-navigation.mjs` with that Freefall on the Python path and Playwright Chromium available. Run the existing approval, host, supervisor, packaged notice and desktop checks in the isolated test guide. Verify a real local vision model and Stop in a dedicated test deployment before enabling it.
4. The local browser comparison replays streamed model responses over loopback. It measures the official engine and browser boundary, including session startup, without inference, Docker transport, database checks or human wait time. Compare the same route with both settings in the deployment. Worker log entries named `freefall.navigation` contain mode, verified count and elapsed milliseconds only. The first interval begins at route start. Later intervals begin at the preceding verified action. Compare only completed routes with the same count.
