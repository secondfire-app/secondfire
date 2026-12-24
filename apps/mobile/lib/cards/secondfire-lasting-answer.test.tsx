import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Pressable: "button", Text: "span", View: "div" }));
vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null }));

import { formatApprovalAnswer } from "../../components/cards/SettledApprovalRow";

it("never says once for an answered yes that lasts for the chat", () => {
  const allow = { id: "allow", label: "Allow in this chat" };
  expect(formatApprovalAnswer("allow", [{ ...allow, lasts: true }], true)).toBe("Approved");
  expect(formatApprovalAnswer("allow", [allow], true)).toBe("Allowed once");
});
