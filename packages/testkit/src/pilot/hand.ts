import { setTimeout as sleep } from "node:timers/promises";
import { pollUntil } from "@secondfire/core";
import type { ScreenProxyTarget } from "@secondfire/core/node/screen-capability";
import {
  SCREEN_TARGET_ENDPOINT,
  SCREEN_VISITOR_HEADER,
} from "@secondfire/core/node/screen-capability";
import type {
  PilotScreenAnswer,
  PilotScreenUse,
} from "@secondfire/core/node/secondfire-pilot-screen";
import { SCREEN_TICKET_PARAM } from "@secondfire/core/node/secondfire-pilot-screen";

const KEYS = { Tab: 0xff09, Enter: 0xff0d, F9: 0xffc6 };
/** Between two keys, as fast as a person writes. */
const KEY_MS = 30;

/**
 * Where a screen link leads, asked as the web server asks: for its page, opened with the cookie of a browser, and
 * then for the connection of that page. Nothing when either is refused.
 */
export async function screenTarget(server: string, link: string, cookie: string) {
  const url = new URL(link);
  const page = await asked(server, url, "page", cookie);
  if (!page?.ticket) return;
  const socket = new URL(url.searchParams.get("path")!, url);
  socket.searchParams.set(SCREEN_TICKET_PARAM, page.ticket);
  return asked(server, socket, "socket");
}

/** Whether a connection that is open on this link may stay so. */
export const screenHolds = async (server: string, link: string) => {
  const url = new URL(link);
  return Boolean(await asked(server, new URL(url.searchParams.get("path")!, url), "recheck"));
};

async function asked(server: string, at: URL, use: PilotScreenUse, cookie?: string) {
  const reply = await fetch(`${server}${SCREEN_TARGET_ENDPOINT}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.SCREEN_PROXY_SECRET}`,
      "content-type": "application/json",
      ...(cookie && { [SCREEN_VISITOR_HEADER]: cookie }),
    },
    body: JSON.stringify({ path: at.pathname + at.search, use }),
  });
  return reply.ok ? ((await reply.json()) as ScreenProxyTarget & PilotScreenAnswer) : undefined;
}

/**
 * A person's keyboard and mouse on a screen, over the connection the page of the screen has. Nothing stands between
 * the two that could stop a key, so one that does not arrive was refused by the computer itself.
 */
export async function openHand({ hostname, port, path }: ScreenProxyTarget) {
  const socket = new WebSocket(`ws://${hostname}:${port}${path}`, ["binary"]);
  socket.binaryType = "arraybuffer";
  let heard = Buffer.alloc(0);
  let closed = false;
  socket.addEventListener("message", ({ data }) => {
    heard = Buffer.concat([heard, Buffer.from(data as ArrayBuffer)]);
  });
  socket.addEventListener("close", () => {
    closed = true;
  });
  const take = async (size: number) => {
    await pollUntil(async () => heard.length >= size || closed || undefined, {
      timeoutMs: 10_000,
      intervalMs: 20,
      onTimeout: () => {
        throw new Error(`The screen said ${heard.length} bytes of ${size}`);
      },
    });
    if (heard.length < size) throw new Error("The screen is closed");
    const taken = heard.subarray(0, size);
    heard = heard.subarray(size);
    return taken;
  };
  const say = (bytes: number[] | Buffer) => {
    if (!closed) socket.send(Uint8Array.from(bytes));
  };
  // Remote framebuffer protocol 3.8, without a password: the link is what lets anybody in.
  say(await take(12));
  await take((await take(1))[0]!);
  say([1]);
  if ((await take(4)).readUInt32BE() !== 0) throw new Error("The screen refused");
  say([1]);
  const about = await take(24);
  const [width, height] = [about.readUInt16BE(0), about.readUInt16BE(2)];
  await take(about.readUInt32BE(20));

  const key = async (code: number) => {
    for (const down of [1, 0]) {
      const bytes = Buffer.from([4, down, 0, 0, 0, 0, 0, 0]);
      bytes.writeUInt32BE(code, 4);
      say(bytes);
    }
    await sleep(KEY_MS);
  };
  return {
    press: (name: keyof typeof KEYS) => key(KEYS[name]),
    write: async (text: string) => {
      for (const letter of text) await key(letter.charCodeAt(0));
    },
    /** In the middle of the screen, where the page is. */
    click: async () => {
      for (const button of [0, 1, 0]) {
        const bytes = Buffer.from([5, button, 0, 0, 0, 0]);
        bytes.writeUInt16BE(width >> 1, 2);
        bytes.writeUInt16BE(height >> 1, 4);
        say(bytes);
        await sleep(KEY_MS);
      }
    },
    closed: () => closed,
    close: () => socket.close(),
  };
}
