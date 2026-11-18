// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConsultantSecurity } from "./ConsultantSecurity";
import {
  ConsultantInvitationLinks,
  ConsultantInviteAction,
  ConsultantMembers,
} from "./ConsultantSettings";

const mocks = vi.hoisted(() => ({
  remove: vi.fn(async () => ({})),
  password: vi.fn(async () => ({ error: null })),
  revoke: vi.fn(async () => ({ error: null })),
}));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<object>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../lib/auth/auth", () => ({
  authClient: { changePassword: mocks.password, revokeOtherSessions: mocks.revoke },
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    consultantAdmin: { list: { queryOptions: () => ({}) } },
    consultantShares: { key: () => [] },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ consultantAdmin: { remove: mocks.remove } }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: [{ consultantId: "c", name: "Giulia", email: "giulia@example.test", documents: 2 }],
    refetch: vi.fn(),
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("../../components/ConfirmDialog", () => ({
  ConfirmDialog: ({
    onConfirm,
    title,
    description,
  }: {
    onConfirm: () => void;
    title: ReactNode;
    description: ReactNode;
  }) => (
    <div role="dialog">
      {title}
      {description}
      <button type="button" onClick={onConfirm}>
        Confirm removal
      </button>
    </div>
  ),
}));
vi.mock("@rakazo/ui-web", () => {
  const Wrap = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Button = ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  );
  return {
    Button,
    Badge: Wrap,
    Dialog: Wrap,
    DialogContent: Wrap,
    DialogTitle: Wrap,
    DropdownMenu: Wrap,
    DropdownMenuContent: Wrap,
    DropdownMenuItem: Button,
    DropdownMenuTrigger: Wrap,
  };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});
it("offers consultant invitations only to the owner", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(<ConsultantInviteAction canInvite={false} onInvite={vi.fn()} />),
  );
  expect(document.querySelector("button")).toBeNull();
  await act(async () => root.render(<ConsultantInviteAction canInvite onInvite={vi.fn()} />));
  expect(document.body.textContent).toContain("Invite a consultant");
  await act(async () => root.unmount());
});
it("labels collaborator and consultant invitation links separately", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <ConsultantInvitationLinks
        collaborator="https://example.test/collaborator"
        consultant="https://example.test/consultant"
      />,
    ),
  );
  expect(
    (document.querySelector('input[aria-label="Collaborator invitation link"]') as HTMLInputElement)
      .value,
  ).toContain("collaborator");
  expect(
    (document.querySelector('input[aria-label="Consultant invitation link"]') as HTMLInputElement)
      .value,
  ).toContain("consultant");
  await act(async () => root.unmount());
});
it("shows the consultant email and asks before removing the assignment", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <ul>
        <ConsultantMembers canManage />
      </ul>,
    ),
  );
  expect(document.body.textContent).toContain("giulia@example.test");
  expect(document.body.textContent).toContain("Unverified email");
  await act(async () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Remove")?.click(),
  );
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Remove Giulia?");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "The consultant immediately loses access to all shared documents.",
  );
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent === "Confirm removal")
      ?.click(),
  );
  expect(mocks.remove).toHaveBeenCalledWith({ consultantId: "c" });
  await act(async () => root.unmount());
});
it("lets the consultant revoke their other sessions from the profile", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<ConsultantSecurity />));
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent === "Sign out other sessions")
      ?.click(),
  );
  expect(mocks.revoke).toHaveBeenCalledOnce();
  expect(document.querySelector('input[autocomplete="current-password"]')).not.toBeNull();
  expect(document.querySelector('input[autocomplete="new-password"]')).not.toBeNull();
  await act(async () => root.unmount());
});
