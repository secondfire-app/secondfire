import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { signInNext } from "../lib/auth/sign-in-next";

const source = readFileSync(new URL("../../public/web-push/worker.js", import.meta.url), "utf8");

it.each([
  "/app/bot-a",
  "/app/g/group-a",
  "/app/c/conversation?space=space-a",
  "//example.invalid",
  "/app/../sign-out",
])("shows one notification and opens only internal chat destinations for %s", async (path) => {
  let data = "";
  let opened = "";
  const handlers = new Map<string, (event: unknown) => void>();
  const origin = "https://app.example.invalid";
  const self = {
    addEventListener: (type: string, handler: (event: unknown) => void) =>
      handlers.set(type, handler),
    registration: {
      showNotification: async (_title: string, options: { data: string }) => {
        data = options.data;
      },
    },
    clients: {
      openWindow: async (url: string) => {
        opened = url;
      },
    },
    navigator: {},
    location: { origin },
  };
  runInNewContext(source, { self, URL });
  expect([...handlers.keys()]).toEqual(["push", "notificationclick"]);
  const tasks: Promise<void>[] = [];
  const waitUntil = (task: Promise<void>) => tasks.push(task);
  handlers.get("push")!({ data: { json: () => ({ title: "Luna", path }) }, waitUntil });
  await Promise.all(tasks);
  handlers.get("notificationclick")!({ notification: { close: () => {}, data }, waitUntil });
  await Promise.all(tasks);
  const valid = path.startsWith("/app/") && !path.includes("..");
  expect(opened).toBe(origin + (valid ? path : "/app"));
  if (valid) expect(signInNext(path)).toBe(path);
});
