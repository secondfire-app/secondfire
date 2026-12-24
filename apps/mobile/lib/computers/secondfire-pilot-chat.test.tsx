// @vitest-environment jsdom
import { notifyManager } from "@tanstack/react-query";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../query/query";
import { usePilotChat, usePilotRestart } from "./secondfire-pilot-chat";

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
let pilot: ReturnType<typeof usePilotChat> & { restart: ReturnType<typeof usePilotRestart> };
function Probe() {
  pilot = { ...usePilotChat(chat, true, tell), restart: usePilotRestart(tell) };
  return null;
}
const sent = (procedure: string) =>
  rpc.mock.calls.filter(([name]) => name === procedure).map(([, input]) => input);

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  queryClient.clear();
  answers = { "pilot/chat": { working: true, unconfirmed: [] } };
  rpc.mockImplementation(async (procedure: string) => answers[procedure]);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("stops the chat's Pilot work from the phone and says how it ended", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  answers["pilot/chat"] = { working: false, unconfirmed: [] };
  answers["threads/stop"] = { ok: true, pilotStop: { state: "stopped", commandStarted: true } };
  await act(async () => pilot.stop.run());
  await vi.waitFor(() =>
    expect(pilot).toMatchObject({
      working: false,
      ended: "Pilot stopped. One action had already started: check its result.",
    }),
  );
  expect(sent("threads/stop")).toEqual([chat]);
});

it("offers a restart once a Stop stays unconfirmed, from the server's signal", async () => {
  await vi.waitFor(() => expect(pilot.working).toBe(true));
  const computer = { botId: "bot-1", name: "Ada", computerId: "computer-1" };
  answers["pilot/chat"] = { working: false, unconfirmed: [computer] };
  await act(async () => signals.get("runs")!());
  await vi.waitFor(() => expect(pilot.unconfirmed).toEqual([computer]));
  answers["computer/restart"] = { computerId: "computer-1", temporaryFilesLost: true };
  answers["pilot/chat"] = { working: false, unconfirmed: [] };
  await act(async () => pilot.restart.run(computer));
  await vi.waitFor(() => expect(pilot.unconfirmed).toEqual([]));
  expect(tell).toHaveBeenCalledWith(expect.stringContaining("its temporary files are gone"));
  expect(sent("computer/restart")).toEqual([{ botId: "bot-1", expectedComputerId: "computer-1" }]);
});
