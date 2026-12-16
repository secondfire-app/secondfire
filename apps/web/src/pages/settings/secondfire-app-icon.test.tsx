// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { AppIconPicker } from "./AppIconPicker";

it("omits the picker without reading or changing the saved Mac icon in Secondfire", async () => {
  const appIcon = { get: vi.fn(async () => "cap"), set: vi.fn(async () => true) };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("rakazoDesktop", { platform: "darwin", appIcon });
  vi.stubEnv("KOALA_PILOT", "1");
  const container = document.createElement("div");
  const root = createQueryRoot(container);
  try {
    await act(async () => root.render(<AppIconPicker />));
    expect(container.firstChild).toBeNull();
    expect(appIcon.get).not.toHaveBeenCalled();
    expect(appIcon.set).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    root.queryClient.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
