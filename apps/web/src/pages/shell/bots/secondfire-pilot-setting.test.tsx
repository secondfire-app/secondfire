// @vitest-environment jsdom
import type { Bot, SecondfirePilot } from "@rakazo/contracts";
import { toast } from "@rakazo/ui-web";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SecondfirePilotNotice } from "../../../components/computers/secondfire-pilot";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import { SecondfirePilotSetting } from "./secondfire-pilot-setting";

const bot = {
  id: "bot-1",
  name: "Ada",
  computerMode: "dedicated",
  updatedAt: "2026-12-24T10:00:00.000Z",
  modelProvider: null,
  modelId: null,
} as unknown as Bot;
const idle: SecondfirePilot = {
  botId: "bot-1",
  admitted: true,
  ownComputer: true,
  on: false,
  working: false,
  unconfirmedComputerId: null,
};

let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;
let sent: Array<{ procedure: string; input: unknown }>;
let answers: Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sent = [];
  answers = {
    "pilot/get": idle,
    me: { defaultProvider: "acme", defaultModel: "acme-1", defaultCredentialId: null },
    "models/list": [{ provider: "acme", id: "acme-1", label: "Acme 1", providerName: "Acme" }],
    "models/credentials": [],
    "spacePolicy/get": null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const procedure = new URL(request.url).pathname.slice("/rpc/".length);
      const { json: input } = await request.json();
      sent.push({ procedure, input });
      return Response.json({ json: answers[procedure] });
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
  await act(async () => root.render(<SecondfirePilotSetting bot={bot} />));
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
};

it("turns Pilot on only after saying who receives the bot's screen", async () => {
  await shown();
  await vi.waitFor(() => expect(sent.map((request) => request.procedure)).toContain("models/list"));
  await act(async () => toggle()!.click());
  expect(document.body.textContent).toContain("images of the bot's screen to Acme.");
  expect(writes("pilot/set")).toEqual([]);
  answers["pilot/get"] = answers["pilot/set"] = { ...idle, on: true };
  await press("Turn on");
  await vi.waitFor(() => expect(toggle()!.getAttribute("aria-checked")).toBe("true"));
  expect(writes("pilot/set")).toEqual([{ botId: "bot-1", on: true }]);
});

it("turns Pilot off at once and says what the computer answered", async () => {
  const success = vi.spyOn(toast, "success");
  answers["pilot/get"] = { ...idle, on: true, working: true };
  await shown();
  expect(host.textContent).toContain("Turning it off stops the work.");
  answers["pilot/set"] = { ...idle, stop: { state: "stopped", commandStarted: false } };
  await act(async () => toggle()!.click());
  await vi.waitFor(() =>
    expect(success).toHaveBeenCalledWith("Pilot stopped. Its computer is off."),
  );
  expect(writes("pilot/set")).toEqual([{ botId: "bot-1", on: false }]);
});

it("stays hidden where Pilot is not offered, and locked without the bot's own computer", async () => {
  answers["pilot/get"] = { ...idle, admitted: false };
  await act(async () => root.render(<SecondfirePilotSetting bot={bot} />));
  await vi.waitFor(() => expect(writes("pilot/get")).not.toEqual([]));
  expect(toggle()).toBeNull();
  await act(async () => root.unmount());
  root = createQueryRoot(host);
  answers["pilot/get"] = { ...idle, ownComputer: false };
  await act(async () =>
    root.render(<SecondfirePilotSetting bot={{ ...bot, computerMode: "team" }} />),
  );
  await vi.waitFor(() => expect(host.textContent).toContain("Turn on “Own computer” first."));
  expect(toggle()!.hasAttribute("data-disabled")).toBe(true);
});

it("offers a restart in the chat while a Stop is unconfirmed, and says when temporary files went", async () => {
  const warning = vi.spyOn(toast, "warning");
  answers["pilot/chat"] = {
    working: false,
    unconfirmed: [{ botId: "bot-1", name: "Ada", computerId: "computer-1" }],
  };
  answers["computer/restart"] = {
    botId: "bot-1",
    computerId: "computer-1",
    temporaryFilesLost: true,
  };
  await act(async () => root.render(<SecondfirePilotNotice chat={{ botId: "bot-1" }} />));
  await vi.waitFor(() =>
    expect(host.textContent).toContain("The computer of Ada did not confirm the Stop."),
  );
  await press("Restart computer");
  await vi.waitFor(() =>
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("its temporary files are gone")),
  );
  expect(writes("computer/restart")).toEqual([
    { botId: "bot-1", expectedComputerId: "computer-1" },
  ]);
});
