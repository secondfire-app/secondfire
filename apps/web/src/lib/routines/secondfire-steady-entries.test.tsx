// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AddTriggerMenu } from "../../pages/routines/routine-editor/add-trigger-menu";
import { emptyRoutineDraftState } from "./routine-draft";

it("adds a trigger that becomes available late only once the menu is opened again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const render = (emailAvailable: boolean) =>
    act(async () =>
      root.render(
        <AddTriggerMenu
          draft={emptyRoutineDraftState()}
          onChange={vi.fn()}
          fieldId="routine"
          messageProviders={[]}
          emailAvailable={emailAvailable}
          webhookConfigured
          onEnsureWebhook={async () => undefined}
        />,
      ),
    );
  const press = () => act(async () => document.querySelector("button")!.click());
  const entries = () =>
    [...document.querySelectorAll('[role="menuitem"]')].map((node) => node.textContent);

  await render(false);
  await press();
  const opened = entries();
  expect(opened).toContain("On a schedule");
  await render(true);
  expect(entries()).toEqual(opened);
  await press();
  await vi.waitFor(() => expect(entries()).toEqual([]));
  await press();
  expect(entries()).toContain("Email");
  await act(async () => root.unmount());
});
