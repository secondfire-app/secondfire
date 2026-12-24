// @vitest-environment jsdom
import { notifyManager } from "@tanstack/react-query";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../query/query";
import {
  useAnnouncements,
  usePilotAllow,
  usePilotChat,
  usePilotRestart,
} from "./secondfire-pilot-chat";

const { rpc, signals } = vi.hoisted(() => ({
  rpc: vi.fn(),
  signals: new Map<string, () => unknown>(),
}));
vi.mock("../api/api", () => ({
  rpc,
  currentApiBase: () => "http://api.test",
  selectedSpaceId: () => "space-1",
  isServerReachable: () => true,
  subscribeServerReachable: () => () => undefined,
  captureApiRequestContext: async () => ({
    apiBase: "http://api.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../api/roster-signals", () => ({
  useSpaceChanges: (kind: string, changed: () => unknown) => signals.set(kind, changed),
}));
vi.mock("../query/screen-query", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    useScreenQuery: (read: object, options: object) =>
      useQuery({ ...read, ...options } as Parameters<typeof useQuery>[0], queryClient),
  };
});
notifyManager.setScheduler((callback) => callback());

let root: Root;
let answers: Record<string, unknown>;
const chat = { botId: "bot-1", sideThreadId: undefined };
const tell = vi.fn();
const announce = vi.fn();
let pilot: ReturnType<typeof usePilotChat> & {
  restart: ReturnType<typeof usePilotRestart>;
  allow: ReturnType<typeof usePilotAllow>;
};
function Probe() {
  pilot = {
    ...usePilotChat(chat, true, tell),
    restart: usePilotRestart(tell),
    allow: usePilotAllow(tell),
  };
  useAnnouncements(
    [
      pilot.working ? { title: "Working" } : null,
      pilot.ended,
      pilot.started ? { title: "Look" } : null,
    ],
    announce,
  );
  return null;
}
const sent = (procedure: string) =>
  rpc.mock.calls.filter(([name]) => name === procedure).map(([, input]) => input);

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  queryClient.clear();
  answers = { "pilot/chat": { working: true, unconfirmed: [], untold: [] } };
  rpc.mockImplementation(async (procedure: string) => {
    const answer = answers[procedure];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("stops the chat's Pilot work from the phone and says how it ended", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  answers["pilot/chat"] = { working: false, unconfirmed: [], untold: [] };
  answers["threads/stop"] = { ok: true, pilotStop: { state: "stopped", commandStarted: false } };
  await act(async () => pilot.stop.run());
  await vi.waitFor(() =>
    expect(pilot).toMatchObject({
      working: false,
      ended: { title: "Pilot stopped", body: "Its computer is off." },
      started: false,
    }),
  );
  expect(sent("threads/stop")).toEqual([{ ...chat, stopId: expect.any(String) }]);
  // Each new state is said once.
  expect(announce.mock.calls).toEqual([["Working"], ["Pilot stopped. Its computer is off."]]);
});

it("keeps saying that an action had already started, even while other work goes on, until closed", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  answers["threads/stop"] = { ok: true, pilotStop: { state: "stopped", commandStarted: true } };
  await act(async () => pilot.stop.run());
  await vi.waitFor(() => expect(pilot).toMatchObject({ working: true, started: true }));
  // What was already on the screen is not said again.
  expect(announce.mock.calls).toEqual([["Working"], ["Look"]]);
  // The person leaves the chat and comes back.
  await act(async () => root.unmount());
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  expect(pilot.started).toBe(true);
  await act(async () => pilot.closeStarted());
  expect(pilot.started).toBe(false);
});

it("finds how a Stop ended whose answer was lost, once the server answers again", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  answers["threads/stop"] = new TypeError("Network request failed");
  await act(async () => pilot.stop.run());
  await vi.waitFor(() => expect(tell).toHaveBeenCalledWith("Failed to stop", expect.anything()));
  expect(sent("pilot/stopped")).toEqual([]);
  answers["pilot/chat"] = { working: false, unconfirmed: [], untold: [] };
  answers["pilot/stopped"] = { state: "stopped", commandStarted: true };
  await act(async () => signals.get("runs")!());
  await vi.waitFor(() =>
    expect(pilot).toMatchObject({ started: true, ended: { title: "Pilot stopped" } }),
  );
  expect(sent("pilot/stopped")).toEqual(sent("threads/stop"));
  await act(async () => pilot.closeStarted());
});

it("lets whoever manages the bot accept a new provider from the chat", async () => {
  const receivers = [{ key: "key-1", name: "Acme", backup: false, told: false }];
  const bot = { botId: "bot-1", name: "Ada", manager: true, receivers };
  answers["pilot/chat"] = { working: false, unconfirmed: [], untold: [bot] };
  await act(async () => signals.get("runs")!());
  await vi.waitFor(() => expect(pilot.untold).toEqual([bot]));
  answers["pilot/chat"] = { working: false, unconfirmed: [], untold: [] };
  await act(async () => pilot.allow.run(bot));
  await vi.waitFor(() => expect(pilot.untold).toEqual([]));
  expect(sent("pilot/set")).toEqual([{ botId: "bot-1", on: true, receivers: ["key-1"] }]);
});

it("offers a restart once a Stop stays unconfirmed, from the server's signal", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  const computer = { botId: "bot-1", name: "Ada", computerId: "computer-1" };
  answers["pilot/chat"] = { working: false, unconfirmed: [computer], untold: [] };
  await act(async () => signals.get("runs")!());
  await vi.waitFor(() => expect(pilot.unconfirmed).toEqual([computer]));
  answers["computer/restart"] = { computerId: "computer-1", temporaryFilesLost: true };
  answers["pilot/chat"] = { working: false, unconfirmed: [], untold: [] };
  await act(async () => pilot.restart.run(computer));
  await vi.waitFor(() => expect(pilot.unconfirmed).toEqual([]));
  expect(tell).toHaveBeenCalledWith(
    "A new computer started",
    expect.stringContaining("its temporary files are gone"),
  );
  expect(sent("computer/restart")).toEqual([{ botId: "bot-1", expectedComputerId: "computer-1" }]);
});
