import { BrowserWindow } from "electron";
import { expect, vi } from "vitest";
import { createWindow } from "./app-window.js";

/** Electron does not report the plugins option after creating a window. Inspect the input instead. */
export function expectIsolatedReader() {
  const opening = new Error("Recorded the application window options");
  const Window = vi.mocked(BrowserWindow);
  Window.mockImplementationOnce(function RecordWindow() {
    throw opening;
  });
  expect(() => createWindow("https://app.example.com/app", null)).toThrow(opening);
  const preferences = Window.mock.lastCall?.[0]?.webPreferences;
  expect(preferences).toMatchObject({
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  });
  expect(preferences?.plugins ?? false).toBe(false);
}
