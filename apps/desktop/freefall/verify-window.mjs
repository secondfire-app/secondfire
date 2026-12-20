// Run only with an isolated Electron test profile and the staged Demo bundle.
// Native events go exclusively to the fixture's WebContents. Nothing controls the OS pointer.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { app, BrowserWindow } from "electron";
import { openFreefallWindow } from "../src/main/freefall/window.ts";
import { startDesktopLocale } from "../src/main/i18n.ts";

const directory = path.resolve(process.argv.at(-1));
const profile = mkdtempSync(path.join(tmpdir(), "secondfire-demo-"));
app.setPath("userData", profile);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
app.on("window-all-closed", () => {});
app.once("quit", () => rmSync(profile, { recursive: true, force: true, maxRetries: 3 }));

async function waitFor(read) {
  for (let i = 0; i < 250; i++) {
    const value = await read();
    if (value) return value;
    await wait(60);
  }
  throw new Error("Demo window did not reach the expected state");
}

async function verify(scenario, expected) {
  const english = scenario === "second";
  startDesktopLocale(english ? "en" : "it", undefined);
  const request = {
    method: "screenFreefall",
    intent: scenario === "guide" ? "guide" : "open",
    botName: "Ada",
    site: "https://records.example.test",
    company: scenario === "second" ? "Officina Sole" : "Officina Luna",
    botId: "bot-1",
    deviceId: "device-1",
    userId: "user-1",
    spaceId: "space-1",
    runId: scenario,
  };
  const connection = new AbortController();
  let current = true;
  const task = openFreefallWindow(
    request,
    connection.signal,
    "server.example.test",
    () => current,
    directory,
  );
  const view = await waitFor(() => BrowserWindow.getAllWindows()[0]);
  const contents = view.webContents;
  const read = (source) => contents.executeJavaScript(source);
  const visible = (text) =>
    waitFor(
      () =>
        view.isVisible() &&
        view.isFocused() &&
        !contents.isLoading() &&
        read(
          'document.querySelector("#next")?.textContent === ' +
            JSON.stringify(text) +
            ' && !document.querySelector("#next").hidden',
        ),
    );
  const click = async (selector) => {
    const [x, y] = await read(
      "(() => {const r = document.querySelector(" +
        JSON.stringify(selector) +
        ").getBoundingClientRect();return [Math.floor(r.x + r.width / 2),Math.floor(r.y + r.height / 2)]})()",
    );
    contents.sendInputEvent({ type: "mouseMove", x, y });
    for (const type of ["mouseDown", "mouseUp"]) {
      contents.sendInputEvent({ type, x, y, button: "left", clickCount: 1 });
    }
  };

  await visible(english ? "Share once" : "Condividi una volta");
  assert.equal(await read("document.documentElement.lang"), english ? "en" : "it");
  assert.equal(await read("typeof require"), "undefined");
  await read('document.querySelector("#next").click()');
  assert.equal(await read('document.querySelector("#next").hidden'), false);
  if (scenario === "decline") await click("#stop");
  else {
    await click("#next");
    if (scenario !== "guide") {
      await visible(english ? "Confirm" : "Conferma");
      assert.equal(await read('document.querySelector("#record").hidden'), true);
      if (scenario === "stop") await click("#stop");
      else if (scenario === "disconnect") connection.abort();
      else if (scenario === "escape")
        contents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      else if (scenario === "close") view.close();
      else {
        if (scenario === "change")
          await read('document.querySelector("h1").textContent = "Officina Sole"');
        if (scenario === "revoke") current = false;
        if (scenario === "uncertain")
          await read(
            'new MutationObserver((rows, observer) => {observer.disconnect(); document.querySelector("#record").hidden = true}).observe(document.querySelector("#record"), {attributes: true})',
          );
        await click("#next");
      }
    }
  }
  const result = await task;
  assert.equal(result.status, expected, scenario);
  if (expected === "verified" || expected === "guided") {
    assert.equal(await read('document.querySelector("#record").hidden'), expected === "guided");
    view.destroy();
  }
  await waitFor(() => contents.isDestroyed());
  console.log(scenario, result.status);
}

app
  .whenReady()
  .then(async () => {
    for (const [scenario, expected] of Object.entries({
      confirm: "verified",
      guide: "guided",
      decline: "stopped",
      stop: "stopped",
      change: "stopped",
      close: "stopped",
      escape: "stopped",
      disconnect: "stopped",
      revoke: "stopped",
      second: "verified",
      uncertain: "uncertain",
    }))
      await verify(scenario, expected);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error.message);
    app.exit(1);
  });
