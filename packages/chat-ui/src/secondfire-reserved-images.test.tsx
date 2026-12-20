// @vitest-environment jsdom

import { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RemoteImagesContext } from "./markdown";
import { ReservedChatImages } from "./secondfire-reserved-images";

function Probe({ seen }: { seen: { current: boolean | null } }) {
  seen.current = useContext(RemoteImagesContext);
  return null;
}

async function loads(device: boolean, reserved: boolean | undefined) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const seen = { current: null as boolean | null };
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <RemoteImagesContext.Provider value={device}>
        <ReservedChatImages reserved={reserved}>
          <Probe seen={seen} />
        </ReservedChatImages>
      </RemoteImagesContext.Provider>,
    ),
  );
  act(() => root.unmount());
  return seen.current;
}

it("keeps web images waiting in a Reserved chat and follows the device elsewhere", async () => {
  expect(await loads(true, true)).toBe(false);
  expect(await loads(true, false)).toBe(true);
  expect(await loads(true, undefined)).toBe(true);
  expect(await loads(false, false)).toBe(false);
});
