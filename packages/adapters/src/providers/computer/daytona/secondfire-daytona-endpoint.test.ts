import { afterEach, describe, expect, it } from "vitest";
import type { DaytonaSandboxSdk } from "./daytona-sandbox.js";
import { createDaytonaSandboxProvider } from "./daytona-sandbox.js";

const KEY = "not-a-real-key";
const constructed: unknown[] = [];

function opener(apiKey: string): Promise<DaytonaSandboxSdk> {
  constructed.push({ apiKey });
  return Promise.resolve({} as DaytonaSandboxSdk);
}

async function open(env: { api?: string; v0?: string }) {
  const previous = {
    api: process.env.DAYTONA_API_URL,
    v0: process.env.DAYTONA_V0_API_URL,
  };
  if (env.api === undefined) delete process.env.DAYTONA_API_URL;
  else process.env.DAYTONA_API_URL = env.api;
  if (env.v0 === undefined) delete process.env.DAYTONA_V0_API_URL;
  else process.env.DAYTONA_V0_API_URL = env.v0;
  try {
    return await createDaytonaSandboxProvider({ apiKey: KEY }, opener);
  } finally {
    if (previous.api === undefined) delete process.env.DAYTONA_API_URL;
    else process.env.DAYTONA_API_URL = previous.api;
    if (previous.v0 === undefined) delete process.env.DAYTONA_V0_API_URL;
    else process.env.DAYTONA_V0_API_URL = previous.v0;
  }
}

describe("Daytona key address", () => {
  afterEach(() => {
    constructed.length = 0;
  });

  it("does not build a client when the configured address is not the one the SDK uses", async () => {
    await expect(open({ api: "https://private.example/api/" })).rejects.toThrow(
      /DAYTONA_API_URL is https:\/\/private\.example\/api, but this Daytona SDK would send DAYTONA_API_KEY to https:\/\/app\.daytona\.io\/api/,
    );
    expect(constructed).toEqual([]);
  });

  it("builds a client when the configured address is the one the SDK uses", async () => {
    await open({ api: "https://private.example/api", v0: "https://private.example/api/" });
    await open({ api: "HTTPS://APP.DAYTONA.IO/api" });
    await open({});
    expect(constructed).toEqual([{ apiKey: KEY }, { apiKey: KEY }, { apiKey: KEY }]);
    expect(JSON.stringify(constructed)).not.toContain("apiUrl");
  });
});
