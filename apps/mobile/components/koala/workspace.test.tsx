// @vitest-environment jsdom

import { KoalaPreferencesContext } from "@rakazo/koala-brand/preferences";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetI18nForTests } from "../../lib/i18n/i18n";
import type { PilotProps } from "./access";
import { KoalaLevels, KoalaModels } from "./access";
import { KoalaAppearanceScreen } from "./appearance";
import { KoalaMemory } from "./memory";
import { KoalaPractices, parsePracticeLink } from "./practices";
import { KoalaProjects, KoalaTeams } from "./projects";

const { reads, request } = vi.hoisted(() => ({
  reads: new Map<string, unknown>(),
  request: vi.fn(),
}));

vi.mock("./api", () => ({
  usePilotRead: (_space: string, path: string, enabled = true) => ({
    data: enabled ? reads.get(path) : undefined,
    isPending: false,
    error: null,
  }),
  pilotRequest: request,
}));
vi.mock("../../lib/api/api", () => ({ currentApiBase: () => "https://koala.example.test" }));
vi.mock("../../lib/native/native", () => ({ useMobileTokens: () => ({}) }));
vi.mock("@rakazo/chat-ui/native", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <p>{children}</p>,
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => <div role="status" />,
  Alert: { alert: vi.fn() },
  Share: { share: vi.fn() },
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  View: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));
vi.mock("../bots/koala-avatar", () => ({ KoalaAvatar: () => <svg /> }));
vi.mock("../native/native-menu-picker", () => ({
  NativeMenuPicker: ({ label }: { label: string }) => (
    <button type="button" aria-label={label}>
      {label}
    </button>
  ),
}));
vi.mock("../settings/settings-group", () => ({
  SettingsGroup: ({ children, label }: { children: ReactNode; label?: string }) => (
    <div>
      {label}
      {children}
    </div>
  ),
  SettingsInputRow: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <input aria-label={accessibilityLabel} />
  ),
  SettingsRow: ({
    title,
    onPress,
    value,
    trailing,
  }: {
    title: string;
    onPress?: () => void;
    value?: string;
    trailing?: ReactNode;
  }) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {title}
      </button>
    ) : (
      <span>
        {title} {value}
        {trailing}
      </span>
    ),
  SettingsSwitch: ({ label, value }: { label: string; value: boolean }) => (
    <button type="button" role="switch" aria-checked={value}>
      {label}
    </button>
  ),
}));

const member: PilotProps = {
  space: "ufficio",
  workspace: {
    access: { member: true, manage: false },
    agents: [
      { id: "agent-a", name: "Cedro", color: null },
      { id: "agent-b", name: "Olmo", color: null },
    ],
  },
  refresh: async () => {},
};
const manager = {
  ...member,
  workspace: { ...member.workspace, access: { member: true, manage: true } },
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  resetI18nForTests();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
  reads.clear();
  request.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function render(children: ReactNode) {
  act(() => root.render(children));
}
function button(label: string) {
  return Array.from(host.querySelectorAll("button")).find((item) => item.textContent === label);
}

describe("Koala native workspace", () => {
  it("shows a member granted model names and reserves changes for managers", () => {
    reads.set("models", { models: [{ id: "cedro", label: "Cedro" }] });
    reads.set("model-grants", { models: [{ id: "cedro", name: "Cedro" }], grants: [], people: [] });
    render(<KoalaModels {...member} />);
    expect(host.textContent).toContain("Cedro");
    expect(button("Nuova concessione")).toBeUndefined();
    render(<KoalaModels {...manager} />);
    expect(button("Nuova concessione")).toBeDefined();
  });

  it("renders a document read-only unless the API grants level changes", () => {
    reads.set("levels-and-approvals", {
      documents: [
        { id: "mine", name: "Il mio foglio", level: "privato", canChangeLevel: true },
        { id: "shared", name: "Foglio condiviso", level: "riservato", canChangeLevel: false },
      ],
      blocked: [],
      deliveries: [],
    });
    render(<KoalaLevels {...member} />);
    expect(button("Il mio foglio")).toBeDefined();
    expect(host.textContent).toContain("Foglio condiviso Riservato");
    expect(button("Foglio condiviso")).toBeUndefined();
    expect(host.textContent).not.toContain("Blocca l’uso nei modelli");
  });

  it("shows projects, but reserves creating a team and roles for managers", () => {
    reads.set("projects", {
      projects: [{ id: "progetto", name: "Acero", canCreatePracticeChat: false }],
    });
    reads.set("teams", { teams: [] });
    render(
      <>
        <KoalaProjects {...member} />
        <KoalaTeams {...member} />
      </>,
    );
    expect(button("Acero")).toBeDefined();
    expect(button("Nuovo progetto")).toBeDefined();
    expect(button("Nuova squadra")).toBeUndefined();
    expect(button("Assegna un ruolo")).toBeUndefined();
    render(<KoalaTeams {...manager} />);
    expect(button("Nuova squadra")).toBeDefined();
    expect(button("Assegna un ruolo")).toBeDefined();
  });

  it("shows chat and sending to a participant, with no practice invite or model controls", () => {
    reads.set("chats", {
      chats: [{ id: "pratica", name: "Studio Acero", practice: true, canManageInvites: false }],
    });
    reads.set("chats/pratica", {
      agents: [{ botId: "agent-a", name: "Cedro" }],
      canAskPractice: false,
    });
    reads.set("chats/pratica/messages", {
      messages: [{ id: "saluto", author: "Ada", body: "Ciao!", replyTo: null }],
    });
    render(<KoalaPractices {...member} initial="pratica" />);
    expect(button("Invia messaggio")).toBeDefined();
    expect(button("Inviti alla pratica")).toBeUndefined();
    expect(button("Modello per la pratica")).toBeUndefined();
    expect(button("Chiedi all’agente")).toBeUndefined();
  });

  it("renders memory search and permission-sensitive settings", () => {
    reads.set("memory", {
      entries: [],
      settings: { writer: false, keeper: false },
      canManage: false,
    });
    render(<KoalaMemory {...member} />);
    expect(host.querySelector('[aria-label="Chiedi alla memoria"]')).not.toBeNull();
    expect(button("Fogli")).toBeDefined();
    expect(button("Impostazioni memoria")).toBeUndefined();
  });

  it("renders appearance controls from personal preferences", () => {
    render(
      <KoalaPreferencesContext.Provider
        value={{ data: { theme: "dark", agents: {} }, error: null, save: async () => {} }}
      >
        <KoalaAppearanceScreen agents={member.workspace.agents} />
      </KoalaPreferencesContext.Provider>,
    );
    for (const label of ["Tema", "Agente", "Orecchie", "Naso", "Pelo"])
      expect(button(label)).toBeDefined();
  });

  it("accepts invite links only for the current deployment", () => {
    const current = "https://koala.example.test";
    const path = "/app/x/koala-chats?pratica=123e4567-e89b-42d3-a456-426614174000&spazio=ufficio";
    expect(parsePracticeLink(current + path, current)).toEqual({
      chat: "123e4567-e89b-42d3-a456-426614174000",
      space: "ufficio",
    });
    expect(parsePracticeLink(`https://other.example.test${path}`, current)).toBeUndefined();
  });
});
