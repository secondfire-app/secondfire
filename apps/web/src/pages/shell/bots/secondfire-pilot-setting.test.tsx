// @vitest-environment jsdom
import type { Bot, PilotReceiver, SecondfirePilot } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { toast } from "@secondfire/ui-web";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  SecondfirePilotNotice,
  stopPilotChat,
} from "../../../components/computers/secondfire-pilot";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import { rpc } from "../../../lib/query/rpc";
import { spaceChanged } from "../../../lib/query/space-changes";
import { SecondfirePilotSetting } from "./secondfire-pilot-setting";

const bot = {
  id: "bot-1",
  name: "Ada",
  computerMode: "dedicated",
  updatedAt: "2026-12-24T10:00:00.000Z",
} as unknown as Bot;
const receiver = (name: string, more: Partial<PilotReceiver> = {}): PilotReceiver => ({
  key: `key-${name}`,
  name,
  backup: false,
  told: false,
  ...more,
});
const acme = receiver("Acme");
const spare = receiver("Spare", { backup: true });
const idle: SecondfirePilot = {
  botId: "bot-1",
  admitted: true,
  ownComputer: true,
  on: false,
  working: false,
  unconfirmedComputerId: null,
  receivers: [acme, spare],
};

let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;
let sent: Array<{ procedure: string; input: unknown }>;
let answers: Record<string, unknown>;
let saved: () => Promise<void>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sent = [];
  answers = { "pilot/get": idle };
  saved = async () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const procedure = new URL(request.url).pathname.slice("/rpc/".length);
      const { json: input } = await request.json();
      sent.push({ procedure, input });
      const answer = answers[procedure];
      if (answer instanceof Error) throw answer;
      if (answer instanceof Response) return answer.clone();
      return Response.json({ json: answer });
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createQueryRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const writes = (procedure: string) =>
  sent.filter((request) => request.procedure === procedure).map(({ input }) => input);
const press = async (name: string) =>
  act(async () =>
    [...document.querySelectorAll("button")].find((item) => item.textContent === name)!.click(),
  );
const toggle = () => host.querySelector<HTMLElement>("[role='switch']");
const shown = async () => {
  await act(async () => root.render(<SecondfirePilotSetting bot={bot} saved={() => saved()} />));
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
};

const refusal = (code: string, message: string) =>
  Response.json({ json: { defined: false, code, status: 409, message } }, { status: 409 });

it("names who receives the screen from the stored models, backups included, before turning on", async () => {
  // The panel is still storing another model.
  const stored = deferred();
  saved = () => stored.promise;
  answers["pilot/get"] = { ...idle, receivers: [receiver("Before")] };
  await shown();
  await act(async () => toggle()!.click());
  expect(document.body.textContent).not.toContain("images of its screen");
  answers["pilot/get"] = idle;
  await act(async () => stored.resolve());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(
      "images of its screen to Acme and, as backup, to Spare.",
    ),
  );
  expect(writes("pilot/set")).toEqual([]);
  answers["pilot/get"] = answers["pilot/set"] = { ...idle, on: true };
  await press("Turn on");
  await vi.waitFor(() => expect(toggle()!.getAttribute("aria-checked")).toBe("true"));
  expect(writes("pilot/set")).toEqual([
    { botId: "bot-1", on: true, receivers: ["key-Acme", "key-Spare"] },
  ]);
});

it("shows the notice again when someone else would receive the screen by now", async () => {
  vi.spyOn(toast, "error");
  await shown();
  await act(async () => toggle()!.click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("to Acme and"));
  answers["pilot/set"] = refusal("secondfire_pilot_receivers", "Read the notice again.");
  answers["pilot/get"] = { ...idle, receivers: [receiver("Newer")] };
  await press("Turn on");
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("images of its screen to Newer."),
  );
});

it("asks a manager, while Pilot is on, before a new provider receives anything", async () => {
  const untold = [{ ...acme, told: true }, receiver("Newer")];
  answers["pilot/get"] = { ...idle, on: true, receivers: untold };
  await shown();
  await vi.waitFor(() => expect(host.textContent).toContain("images of its screen to Newer."));
  answers["pilot/set"] = answers["pilot/get"] = {
    ...idle,
    on: true,
    receivers: untold.map((item) => ({ ...item, told: true })),
  };
  await press("Allow");
  await vi.waitFor(() => expect(host.textContent).not.toContain("Newer"));
  expect(writes("pilot/set")).toEqual([
    { botId: "bot-1", on: true, receivers: ["key-Acme", "key-Newer"] },
  ]);
  // In the chat, someone who cannot allow it is told who can.
  answers["pilot/chat"] = {
    working: false,
    unconfirmed: [],
    untold: [{ botId: "bot-1", name: "Ada", manager: false, receivers: untold }],
  };
  await act(async () => root.render(<SecondfirePilotNotice chat={{ botId: "bot-1" }} />));
  await vi.waitFor(() => expect(host.textContent).toContain("until whoever manages the bot"));
  expect(host.querySelector("button")).toBeNull();
});

it("turns Pilot off at once and says what the computer answered", async () => {
  const success = vi.spyOn(toast, "success");
  // The panel is still storing something else: turning off never waits for it.
  saved = () => deferred().promise;
  answers["pilot/get"] = { ...idle, on: true, working: true };
  await shown();
  expect(host.textContent).toContain("Turning it off stops the work.");
  answers["pilot/set"] = { ...idle, stop: { state: "stopped", commandStarted: false } };
  await act(async () => toggle()!.click());
  await vi.waitFor(() =>
    expect(success).toHaveBeenCalledWith(
      "Pilot stopped",
      expect.objectContaining({ description: "Its computer is off." }),
    ),
  );
  expect(writes("pilot/set")).toEqual([{ botId: "bot-1", on: false }]);
});

it("stays hidden where Pilot is not offered, and locked without the bot's own computer", async () => {
  answers["pilot/get"] = { ...idle, admitted: false };
  await act(async () => root.render(<SecondfirePilotSetting bot={bot} saved={() => saved()} />));
  await vi.waitFor(() => expect(writes("pilot/get")).not.toEqual([]));
  expect(toggle()).toBeNull();
  await act(async () => root.unmount());
  root = createQueryRoot(host);
  answers["pilot/get"] = { ...idle, ownComputer: false };
  await act(async () =>
    root.render(<SecondfirePilotSetting bot={{ ...bot, computerMode: "team" }} saved={saved} />),
  );
  await vi.waitFor(() => expect(host.textContent).toContain("Turn on “Own computer” first."));
  expect(toggle()!.hasAttribute("data-disabled")).toBe(true);
  // The reason describes the switch instead of being part of its name.
  const labels = [...host.querySelectorAll("label")].map((label) => label.textContent);
  expect(labels).toEqual(["Pilot"]);
  const reason = document.getElementById(toggle()!.getAttribute("aria-describedby")!);
  expect(reason?.textContent).toBe("Turn on “Own computer” first.");
});

it("keeps the restart in the settings where Pilot is no longer offered", async () => {
  answers["pilot/get"] = { ...idle, admitted: false, unconfirmedComputerId: "computer-1" };
  answers["computer/restart"] = { botId: "bot-1", computerId: "computer-1" };
  await shown();
  await press("Restart computer");
  await vi.waitFor(() =>
    expect(writes("computer/restart")).toEqual([
      { botId: "bot-1", expectedComputerId: "computer-1" },
    ]),
  );
});

it("tells how a Stop ended whose answer was lost, until the person closes it", async () => {
  const warning = vi.spyOn(toast, "warning");
  const chat = { botId: "bot-lost" };
  answers["pilot/chat"] = { working: true, unconfirmed: [], untold: [] };
  answers["pilot/stopped"] = { state: "stopped", commandStarted: true };
  await act(async () => root.render(<SecondfirePilotNotice chat={chat} />));
  await vi.waitFor(() => expect(writes("pilot/chat")).toHaveLength(1));
  answers["threads/stop"] = new TypeError("Failed to fetch");
  await expect(stopPilotChat(rpc, chat)).rejects.toThrow();
  expect(warning).not.toHaveBeenCalled();
  // The connection is back.
  await act(async () => spaceChanged("runs", root.queryClient));
  expect(writes("pilot/chat")).toHaveLength(2);
  await vi.waitFor(() =>
    expect(warning).toHaveBeenCalledWith(
      "One action had already started",
      expect.objectContaining({ duration: Number.POSITIVE_INFINITY }),
    ),
  );
  const [lost] = writes("threads/stop") as Array<{ stopId: string }>;
  expect(writes("pilot/stopped")).toEqual([{ ...chat, stopId: lost!.stopId }]);
});

it("offers a restart in the chat while a Stop is unconfirmed, and says when temporary files went", async () => {
  const warning = vi.spyOn(toast, "warning");
  answers["pilot/chat"] = {
    working: false,
    unconfirmed: [{ botId: "bot-1", name: "Ada", computerId: "computer-1" }],
    untold: [],
  };
  answers["computer/restart"] = {
    botId: "bot-1",
    computerId: "computer-1",
    temporaryFilesLost: true,
  };
  await act(async () => root.render(<SecondfirePilotNotice chat={{ botId: "bot-1" }} />));
  await vi.waitFor(() =>
    expect(host.textContent).toContain("The computer of Ada did not confirm the Stop"),
  );
  await press("Restart computer");
  await vi.waitFor(() =>
    expect(warning).toHaveBeenCalledWith(
      "A new computer started",
      expect.objectContaining({
        description: expect.stringContaining("its temporary files are gone"),
      }),
    ),
  );
  expect(writes("computer/restart")).toEqual([
    { botId: "bot-1", expectedComputerId: "computer-1" },
  ]);
});
