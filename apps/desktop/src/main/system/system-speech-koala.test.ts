import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { WebContents } from "electron";
import { expect, it, vi } from "vitest";
import { createSystemSpeech } from "./system-speech.js";

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
    kill: vi.fn(),
  });
}

it("passes the local-only requirement to the native helper", () => {
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false, send: vi.fn() });
  const event = { sender: contents as unknown as WebContents };
  const spawn = vi.fn(() => fakeChild() as unknown as ChildProcessWithoutNullStreams);
  const speech = createSystemSpeech(
    () => ({ webContents: event.sender, url: "https://app.example.com" }),
    spawn,
  );
  expect(speech.start(event, "it-IT", 7, true)).toBe(true);
  expect(spawn).toHaveBeenCalledWith("it-IT", true);
  speech.abort(event, 7);
});
