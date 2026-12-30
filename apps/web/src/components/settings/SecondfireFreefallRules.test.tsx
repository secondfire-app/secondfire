// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { SecondfireFreefallAllowRule } from "@secondfire/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = {
  freefallRules: {
    list: vi.fn(async (): Promise<SecondfireFreefallAllowRule[]> => []),
    remove: vi.fn(async () => ({ ok: true as const })),
  },
};

vi.mock("../../lib/query/query", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return {
    useSpaceQueries: () => ({
      freefallRules: {
        list: {
          queryKey: ({ input }: { input: Record<string, never> }) => [
            "freefallRules",
            "list",
            input,
          ],
          queryOptions: ({ input }: { input: Record<string, never> }) => ({
            queryKey: ["freefallRules", "list", input],
            queryFn: () => rpcMock.freefallRules.list(),
          }),
        },
      },
    }),
    useSave: <T,>(options: {
      save: (value: T, rpc: typeof rpcMock) => Promise<void>;
      onFailed?: (error: unknown) => void;
    }) => {
      const mutation = useMutation({
        mutationFn: (value: T) => options.save(value, rpcMock),
        onError: options.onFailed,
      });
      return {
        pending: mutation.isPending,
        run: (value: T) => mutation.mutate(value),
      };
    },
  };
});

import { SecondfireFreefallRules } from "./SecondfireFreefallRules";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  i18n.loadAndActivate({
    locale: "it",
    messages: {
      cSfflb: "Azioni del bot sul computer",
      RTAuh7: "Aprire pagine web",
      zVRmUW: "Eseguire comandi",
    },
  });
  rpcMock.freefallRules.list.mockReset();
  rpcMock.freefallRules.remove.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  i18n.activate("en");
});

describe("SecondfireFreefallRules", () => {
  it("shows a countdown and stops only the selected grant", async () => {
    const now = Date.now();
    const rule = {
      botId: "bot-1",
      botName: "Ada",
      actionKind: "browser_act" as const,
      site: "https://example.test",
      createdAt: new Date(now).toISOString(),
    };
    rpcMock.freefallRules.list.mockResolvedValue([
      {
        ...rule,
        browserWork: "titolo e intestazioni",
        grantId: "grant-1",
        expiresAt: new Date(now + 540000).toISOString(),
      },
      { ...rule, grantId: "expired", expiresAt: new Date(now - 1).toISOString() },
      rule,
    ]);
    const client = new QueryClient();
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider i18n={i18n}>
            <SecondfireFreefallRules />
          </I18nProvider>
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await vi.waitFor(() => expect(rpcMock.freefallRules.list).toHaveBeenCalled());
    });
    await vi.waitFor(() => expect(container.querySelectorAll("button")).toHaveLength(2));
    expect(container.textContent).toContain("titolo e intestazioni");
    expect(container.textContent).toMatch(/9:00|8:5[0-9]/);
    await act(async () => container.querySelector("button")!.click());
    expect(rpcMock.freefallRules.remove).toHaveBeenCalledWith(
      expect.objectContaining({ grantId: "grant-1" }),
    );
    await vi.waitFor(() => expect(container.querySelectorAll("button")).toHaveLength(1));
  });

  it("lists per-bot Freefall rules in Italian and revokes a rule on click", async () => {
    rpcMock.freefallRules.list.mockResolvedValue([
      {
        botId: "bot-1",
        botName: "Ada",
        actionKind: "browser_navigate",
        site: "https://example.test:8443",
        createdAt: "2026-12-19T20:00:00.000Z",
      },
      {
        botId: "bot-2",
        botName: "Bruno",
        actionKind: "shell",
        createdAt: "2026-12-19T20:05:00.000Z",
      },
    ]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <I18nProvider i18n={i18n}>
            <SecondfireFreefallRules />
          </I18nProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.textContent).toContain("Azioni del bot sul computer");
    expect(container.textContent).toContain("Aprire pagine web");
    expect(container.textContent).toContain("Ada");
    expect(container.textContent).toContain("https://example.test:8443");
    expect(container.textContent).toContain("Eseguire comandi");
    expect(container.textContent).toContain("Bruno");

    const removeButtons = container.querySelectorAll("button");
    expect(removeButtons).toHaveLength(2);
    await act(async () => {
      removeButtons[0]!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(rpcMock.freefallRules.remove).toHaveBeenCalledWith({
      botId: "bot-1",
      actionKind: "browser_navigate",
      site: "https://example.test:8443",
    });
    expect(container.textContent).not.toContain("Aprire pagine web");
    expect(container.textContent).toContain("Eseguire comandi");
  });

  it("reads the list again when what it showed could not be removed", async () => {
    const rule = {
      ...{ botId: "bot-1", botName: "Ada", actionKind: "browser_act" as const },
      ...{ site: "https://example.test", createdAt: "2026-12-19T20:00:00.000Z" },
    };
    rpcMock.freefallRules.list.mockResolvedValueOnce([{ ...rule, grantId: "shown" }]);
    rpcMock.freefallRules.list.mockResolvedValue([{ ...rule, grantId: "given-since" }]);
    rpcMock.freefallRules.remove.mockRejectedValue(new Error("SECONDFIRE_PERMISSION_NOT_FOUND"));
    await act(async () =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider i18n={i18n}>
            <SecondfireFreefallRules />
          </I18nProvider>
        </QueryClientProvider>,
      ),
    );
    for (const grantId of ["shown", "given-since"]) {
      await vi.waitFor(() => expect(container.querySelectorAll("button")).toHaveLength(1));
      await act(async () => {
        container.querySelector("button")!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(rpcMock.freefallRules.remove).toHaveBeenLastCalledWith(
        expect.objectContaining({ grantId }),
      );
    }
  });

  it("renders nothing when there are no Freefall rules (or Freefall is off)", async () => {
    rpcMock.freefallRules.list.mockResolvedValue([]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <I18nProvider i18n={i18n}>
            <SecondfireFreefallRules />
          </I18nProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector('[data-testid="secondfire-freefall-rules"]')).toBeNull();
  });
});
