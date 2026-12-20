import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FreefallDesktopReply, FreefallDesktopRequest } from "@rakazo/contracts";
import { freefallDesktopTarget } from "@rakazo/contracts";
import type { BrowserWindow } from "electron";
import { exchange } from "./protocol.js";

const WORLD = 1073;
let active = false;

type Target = {
  token: string;
  record: string;
  box: Electron.Rectangle;
};

async function accessibleButton(
  contents: Electron.WebContents,
  box: Electron.Rectangle,
  label: string,
) {
  const { backendNodeId } = await contents.debugger.sendCommand("DOM.getNodeForLocation", {
    x: box.x + Math.floor(box.width / 2),
    y: box.y + Math.floor(box.height / 2),
  });
  const { nodes } = await contents.debugger.sendCommand("Accessibility.getPartialAXTree", {
    backendNodeId,
  });
  const control = nodes.find((node: { role?: { value: string } }) => node.role?.value === "button");
  if (!control || control.ignored || control.name?.value !== label || !control.backendDOMNodeId)
    throw new Error("Pulsante non disponibile.");
  return control.backendDOMNodeId as number;
}

// A fresh, memory-only Chromium session owns exactly one packaged document. The
// reserved origin never resolves on the network and no other renderer sees the image.
export async function openFreefallWindow(
  request: FreefallDesktopRequest,
  signal: AbortSignal,
  recipient: string,
  current: () => boolean,
  directory = path.join(process.resourcesPath, "secondfire-freefall"),
): Promise<FreefallDesktopReply> {
  const stopped = { status: "stopped" } as const;
  const { BrowserWindow, powerMonitor, session } = await import("electron");
  const locked = () => powerMonitor.getSystemIdleState(1) === "locked";
  if (active || signal.aborted || !current() || locked()) return stopped;
  active = true;
  const stop = new AbortController();
  const lifetime = AbortSignal.any([signal, stop.signal, AbortSignal.timeout(105_000)]);
  let window: BrowserWindow | undefined;
  let attempted = false;
  let finished = false;
  const cancel = () => stop.abort();
  const destroy = () => {
    if (window && !window.isDestroyed()) window.destroy();
  };
  lifetime.addEventListener("abort", destroy, { once: true });
  powerMonitor.on("lock-screen", cancel);
  powerMonitor.on("suspend", cancel);
  try {
    const [html, panelSource, targetSource] = await Promise.all(
      ["record.html", "panel.js", "target.js"].map((file) =>
        readFile(path.join(directory, file), "utf8"),
      ),
    );
    lifetime.throwIfAborted();
    if (!current() || !html || !panelSource || !targetSource) return stopped;
    const url = `${request.site}/`;
    const isolated = session.fromPartition(`freefall-${randomUUID()}`, { cache: false });
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    isolated.webRequest.onBeforeRequest((details, callback) =>
      callback({
        cancel: details.url !== url || details.resourceType !== "mainFrame",
      }),
    );
    isolated.protocol.handle("https", (input) =>
      input.url === url && input.method === "GET"
        ? new Response(html, {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
              "Cache-Control": "no-store",
            },
          })
        : Response.error(),
    );
    const view = new BrowserWindow({
      width: 640,
      height: 550,
      useContentSize: true,
      resizable: false,
      fullscreenable: false,
      show: false,
      autoHideMenuBar: true,
      title: "Secondfire Demo",
      webPreferences: {
        session: isolated,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
        webSecurity: true,
        spellcheck: false,
        navigateOnDragDrop: false,
      },
    });
    window = view;
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => {
      event.preventDefault();
      cancel();
    });
    contents.on("before-input-event", (event, input) => {
      if (input.key === "Escape") {
        event.preventDefault();
        destroy();
      }
    });
    contents.once("render-process-gone", cancel);
    view.once("closed", () => {
      isolated.protocol.unhandle("https");
      cancel();
    });
    await view.loadURL(url);
    contents.on("did-start-navigation", cancel);
    view.once("blur", cancel);
    view.once("minimize", cancel);
    view.once("hide", cancel);
    view.show();
    contents.focus();
    const check = () => {
      lifetime.throwIfAborted();
      if (
        !current() ||
        locked() ||
        view.isDestroyed() ||
        !view.isFocused() ||
        !view.isVisible() ||
        !contents.isFocused() ||
        contents.getURL() !== url ||
        contents.getZoomFactor() !== 1
      )
        throw new Error("Finestra non disponibile.");
    };
    const call = (source: string, operation: string, data: object) =>
      contents.executeJavaScriptInIsolatedWorld(WORLD, [
        { code: `(${source}\n)(${JSON.stringify(operation)},${JSON.stringify(data)})` },
      ]);
    const { company, site, botName } = request;
    const { record, label } = freefallDesktopTarget(company);
    const panel = (stage: string, title: string, detail: string, action?: string) =>
      call(panelSource, stage, { company, record, label, site, title, detail, action });
    const target = (action: string, extra?: object) =>
      call(targetSource, action, { site, company, label, localConsent: true, ...extra });
    const owner = `${botName} su ${recipient}`;
    const guide = request.intent === "guide";
    if (
      (await panel(
        "share",
        `Condividere questa finestra con ${owner}?`,
        "Il bot riceve solo ditta, sito, documento, nome del pulsante ed esito. Le immagini restano qui.",
        "Condividi una volta",
      )) !== true
    )
      return stopped;
    check();
    await panel("read", "Freefall sta leggendo il pulsante…", "Puoi fermare la prova con Esc.");
    contents.debugger.attach("1.3");
    const before: Target | null = await target("prepare");
    if (!before?.token || before.record !== record) return stopped;
    const { x, y, width, height } = before.box;
    const capture = async () => {
      check();
      const image = await contents.capturePage({ x, y, width, height });
      if (image.isEmpty()) throw new Error("Immagine non disponibile.");
      return image.resize({ width, height, quality: "best" }).toJPEG(85);
    };
    const node = await accessibleButton(contents, before.box, label);
    const jpeg = await capture();
    const unchanged = async () => {
      check();
      const now: Target | null = await target("inspect");
      if (
        now?.token !== before.token ||
        now.record !== record ||
        (await accessibleButton(contents, before.box, label)) !== node ||
        !(await capture()).equals(jpeg)
      )
        throw new Error("Il documento è cambiato.");
      check();
    };
    // The local prompt cannot outlive the official confirmation window.
    const expiresAt = Date.now() + 60_000;
    const timer = setTimeout(cancel, 60_000);
    try {
      const expected = await exchange(directory, label, jpeg, { permission: "preview" }, lifetime);
      if (expected === "verified") return stopped;
      await unchanged();
      if (!guide) {
        if (
          (await panel(
            "confirm",
            `Aprire la scheda ${record} di ${company}?`,
            `${owner} propone un clic su «${label}». La conferma vale solo per questo clic.`,
            "Conferma",
          )) !== true
        )
          return stopped;
        check();
        await panel(
          "working",
          "Verifica in corso…",
          "Se la scheda è già aperta, Stop non può richiuderla.",
        );
        const result = await exchange(
          directory,
          label,
          jpeg,
          {
            permission: "once",
            expected,
            press: async (child) => {
              await unchanged();
              child.throwIfAborted();
              if (Date.now() >= expiresAt) return false;
              attempted = true;
              if ((await target("press", { token: before.token, expiresAt })) !== true)
                return false;
              check();
              return (await target("verify")) === true;
            },
          },
          lifetime,
        );
        if (result !== "verified") return { status: "uncertain" };
      }
      check();
    } finally {
      clearTimeout(timer);
    }
    contents.debugger.detach();
    await panel(
      "finished",
      guide ? `Freefall indica «${label}».` : `Scheda ${record} aperta e verificata.`,
      guide
        ? "La guida non ha effettuato clic. La condivisione è terminata."
        : "La condivisione è terminata.",
    );
    check();
    finished = true;
    return { status: guide ? "guided" : "verified" };
  } catch {
    return attempted ? { status: "uncertain" } : stopped;
  } finally {
    active = false;
    lifetime.removeEventListener("abort", destroy);
    powerMonitor.off("lock-screen", cancel);
    powerMonitor.off("suspend", cancel);
    if (!finished) destroy();
  }
}
