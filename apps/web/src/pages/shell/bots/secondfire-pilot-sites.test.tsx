// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import { SecondfirePilotSites } from "./secondfire-pilot-sites";

let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;
let sites: string[];
let left: unknown[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  left = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      if (!request.url.endsWith("/pilot/leave"))
        return Response.json({ json: sites.map((site) => ({ site })) });
      const { json: input } = await request.json();
      left.push(input);
      sites = sites.filter((site) => site !== input.site);
      return Response.json({ json: { ok: true } });
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createQueryRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const row = () => host.querySelector<HTMLElement>('[data-testid="pilot-sites"]');
const listed = () => [...document.querySelectorAll("li")].map((item) => item.textContent);

it("opens the sites Pilot is signed in to and signs out of the one that was pressed", async () => {
  sites = ["https://posta.example", "https://fornitore.example"];
  await act(async () => root.render(<SecondfirePilotSites botId="bot-1" />));
  await vi.waitFor(() => expect(row()?.textContent).toBe("Sites Pilot is signed in to2"));
  expect(listed()).toEqual([]);
  await act(async () => row()!.click());
  expect(listed()).toEqual(["posta.exampleSign out", "fornitore.exampleSign out"]);
  await act(async () => document.querySelectorAll<HTMLElement>("li button")[1]!.click());
  await vi.waitFor(() => expect(listed()).toEqual(["posta.exampleSign out"]));
  expect(left).toEqual([{ botId: "bot-1", site: "https://fornitore.example" }]);
});

it("shows no row where Pilot is signed in nowhere", async () => {
  sites = [];
  await act(async () => root.render(<SecondfirePilotSites botId="bot-1" />));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  await act(async () => undefined);
  expect(host.innerHTML).toBe("");
});
