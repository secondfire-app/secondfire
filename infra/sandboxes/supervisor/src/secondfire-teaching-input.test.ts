import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docker, supervisorToken } from "./context.js";
import { supervisorApp } from "./routes.js";
import { computerScreenBoots, computerScreens } from "./screens.js";
import { holdsTeachingScreen } from "./secondfire-teaching-input.js";

it("reuses only the ready assignment for this boot and driver lease", () => {
  const slot = { index: 0, ensuredAt: 1, controlled: true, controlToken: "driver" };
  expect(holdsTeachingScreen(slot, "driver", "boot", "boot")).toBe(true);
  expect(holdsTeachingScreen(slot, "other-driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen(slot, "driver", "restarted", "boot")).toBe(false);
  expect(holdsTeachingScreen({ ...slot, releasing: true }, "driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen({ ...slot, controlled: false }, "driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen({ index: 0, ensuredAt: 1 }, "driver", "boot", "boot")).toBe(false);
});

describe("teaching through /actions", () => {
  const id = "teaching-fixture";
  const request = (body: object) =>
    supervisorApp.request(`/computers/${id}/actions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${supervisorToken}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": "bot",
        "x-rakazo-space-id": "space",
      },
      body: JSON.stringify(body),
    });
  const actions = [{ kind: "key", key: "a" }];
  const exec = vi.fn(async () => ({
    start: async () => Readable.from([Buffer.from("Example window\n")]),
    inspect: async () => ({ ExitCode: 0 }),
  }));
  const control = vi.fn<typeof fetch>();
  beforeEach(() => {
    control.mockReset();
    exec.mockClear();
    vi.stubGlobal("fetch", control);
    vi.spyOn(docker, "getContainer").mockReturnValue({
      inspect: async () => ({
        Config: {
          Labels: {
            "koala.desktop.control-token": "fixture-token",
            "rakazo.managed": "true",
            "rakazo.botId": "bot",
            "rakazo.spaceId": "space",
          },
        },
        State: { Running: true, StartedAt: "boot" },
        HostConfig: { NetworkMode: "bridge" },
        NetworkSettings: {
          Networks: { bridge: { IPAddress: "127.0.0.1" } },
          Ports: { "7070/tcp": [{ HostIp: "127.0.0.1", HostPort: "7070" }] },
        },
      }),
      exec,
    } as unknown as ReturnType<typeof docker.getContainer>);
    computerScreens.set(
      id,
      new Map([
        [
          "bot",
          {
            index: 0,
            ensuredAt: 1,
            controlled: true,
            controlToken: "driver",
          },
        ],
      ]),
    );
    computerScreenBoots.set(id, "boot");
  });
  afterEach(() => {
    computerScreens.delete(id);
    computerScreenBoots.delete(id);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses HTTP without observing for the current driver, then reads title only", async () => {
    control.mockResolvedValueOnce(Response.json({ completed: 1 }));
    const response = await request({ userControlLeaseId: "driver", actions });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ completed: 1 });
    expect(JSON.parse(String(control.mock.calls[0]?.[1]?.body))).toMatchObject({
      observe: false,
      display: ":1",
    });
    expect(exec).not.toHaveBeenCalled();

    const title = await request({ windowTitle: true, actions: [] });
    expect(title.status).toBe(200);
    await expect(title.json()).resolves.toEqual({ completed: 0, windowTitle: "Example window" });
    expect(exec.mock.calls).toEqual([
      [
        expect.objectContaining({
          Cmd: ["env", "DISPLAY=:1", "xdotool", "getactivewindow", "getwindowname"],
        }),
      ],
    ]);
    expect(control).toHaveBeenCalledTimes(1);
  });

  it("skips an optional title when the screen has no ready assignment", async () => {
    computerScreens.delete(id);
    const response = await request({ windowTitle: true, actions: [] });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ completed: 0, windowTitle: null });
    expect(exec).not.toHaveBeenCalled();
    expect(control).not.toHaveBeenCalled();
  });

  it("rejects a stale driver and non-input actions before reaching the desktop", async () => {
    expect((await request({ userControlLeaseId: "viewer", actions })).status).toBe(500);
    expect(
      (await request({ userControlLeaseId: "driver", actions: [{ kind: "wait", ms: 1 }] })).status,
    ).toBe(500);
    expect(control).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });

  it("executes the fallback only if the connection never reached the service", async () => {
    control.mockRejectedValueOnce(new Error("response lost"));
    expect((await request({ userControlLeaseId: "driver", actions })).status).toBe(500);
    expect(exec).not.toHaveBeenCalled();

    control.mockRejectedValueOnce(
      Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
      }),
    );
    expect((await request({ userControlLeaseId: "driver", actions })).status).toBe(200);
    expect(exec).toHaveBeenCalledTimes(1);
  });
});
