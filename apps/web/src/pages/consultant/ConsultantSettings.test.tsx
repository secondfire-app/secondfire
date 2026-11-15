// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ConsultantInvitationLinks, ConsultantInviteDialog } from "./ConsultantSettings";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: String.raw }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@rakazo/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Dialog: ({ children }: { children: ReactNode }) => children,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  Button: ({ variant: _variant, ...props }: ComponentProps<"button"> & { variant?: string }) => (
    <button type="button" {...props} />
  ),
}));
it("chooses the separate consultant invitation without inviting a full member", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const consultant = vi.fn(async () => undefined),
    collaborator = vi.fn(async () => undefined);
  await act(async () =>
    root.render(
      <ConsultantInviteDialog
        open
        onClose={() => undefined}
        onCollaborator={collaborator}
        onConsultant={consultant}
      />,
    ),
  );
  expect((host.querySelector('input[value="collaborator"]') as HTMLInputElement).checked).toBe(
    true,
  );
  await act(async () =>
    (host.querySelector('input[value="consultant"]') as HTMLInputElement).click(),
  );
  await act(async () =>
    [...host.querySelectorAll("button")]
      .find((button) => button.textContent === "Create invitation link")
      ?.click(),
  );
  expect(consultant).not.toHaveBeenCalled();
  const address = host.querySelector('input[type="email"]') as HTMLInputElement;
  expect(address).not.toBeNull();
  expect(host.textContent).toContain(
    "Koala does not send email: send the link to the consultant yourself. The address is not verified.",
  );
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      address,
      "giulia@example.test",
    );
    address.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    [...host.querySelectorAll("button")]
      .find((button) => button.textContent === "Create invitation link")
      ?.click(),
  );
  expect(consultant).toHaveBeenCalledWith("giulia@example.test");
  expect(collaborator).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("marks the pending consultant invitation link and its email as unverified", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <ConsultantInvitationLinks
          consultant="https://example.test/consultant/invite/invented"
          consultantEmail="pending@example.test"
        />,
      ),
    );
    expect(host.textContent).toContain("pending@example.test");
    expect(host.textContent).toContain("Unverified email");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
