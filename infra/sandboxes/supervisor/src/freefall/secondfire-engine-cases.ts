import { resolveSupervisorToken } from "@rakazo/core/node/secrets-guard";
import type { Mock } from "vitest";
import { expect } from "vitest";
import type { supervisorApp } from "../index.js";

export async function verifyEngineRoute(
  app: typeof supervisorApp,
  mock: { exec: Mock; stdin: string[] },
) {
  const request = {
    command: "freefall",
    permission: "preview",
    site: "https://records.example.test",
    company: "Officina Luna",
    label: "Apri scheda D14",
    ref: "e12",
  };
  const send = (body: object, lease: string) =>
    app.request("/computers/engine/browser", {
      method: "POST",
      headers: {
        authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": "home",
        "x-rakazo-space-id": "space",
        "x-rakazo-screen-id": "first",
        "x-rakazo-screen-lease-id": lease,
      },
      body: JSON.stringify(body),
    });

  expect((await send(request, "")).status).toBe(400);
  expect((await send({ ...request, permission: "once" }, "run:2")).status).toBe(400);
  expect((await send({ ...request, x: 1 }, "run:2")).status).toBe(400);
  expect(mock.exec).not.toHaveBeenCalled();
  expect(await (await send(request, "run:2")).json()).toMatchObject({ ok: true });
  const command: string[] = mock.exec.mock.calls.at(-1)?.[0].Cmd;
  expect(command.slice(-2)).toEqual([expect.stringMatching(/-page-browser$/), "freefall"]);
  expect(command.join(" ")).not.toContain(request.label);
  expect(JSON.parse(mock.stdin.at(-1)!)).toEqual(request);
  mock.exec.mockClear();
  expect(await (await send(request, "run:1")).json()).toMatchObject({ ok: false, stopped: true });
  expect(mock.exec).not.toHaveBeenCalled();
}
