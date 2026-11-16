import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { MemoryReceipt } from "@rakazo/contracts";
import { BotSchema } from "@rakazo/contracts";
import { parseMemorySheet } from "@rakazo/core";

// The real entry point, router, shell, sidebar and memory page; only API responses use invented data.
const date = "2026-11-16T09:42:00.000Z";
const bots = ["Koala Manager", "Legale", "Amministrazione"].map((name, index) =>
  BotSchema.parse({
    id: `agent-${index}`,
    spaceId: "receipt-space",
    name,
    title: "",
    description: "",
    instructions: "",
    color: ["#FF781C", "#2A92FE", "#00C972"][index],
    notifyOnFinish: false,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    unread: false,
    parentBotId: null,
    memoryScope: null,
    threadId: `thread-${index}`,
    preview: "",
    status: "idle",
    computerMode: "team",
    updatedAt: date,
    createdAt: date,
    voiceId: null,
    autoSpeak: false,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    webhookConfigured: false,
    spawnKey: null,
  }),
);
const me = {
  userId: "marta",
  email: "marta@example.test",
  name: "Marta Bianchi",
  spaceId: "receipt-space",
  memorySheetsEnabled: true,
  labs: [],
  labsAvailable: [],
  ticketBoardEnabled: false,
  phoneCallsEnabled: false,
  navLinks: [],
  isDeploymentOwner: false,
  isAdmin: false,
  needsModel: false,
  defaultProvider: "openai",
  defaultModel: "invented",
  hostCredentialProvider: null,
  hostCredentialSource: null,
  computerHost: null,
  canChooseHostComputer: false,
  sandboxProvider: "none",
  avatarStyle: "robot",
  billingEnabled: false,
  timezone: "Europe/Rome",
  locale: "it",
};
const receipt = (changes: Partial<MemoryReceipt> = {}): MemoryReceipt => ({
  id: "receipt-0",
  botId: "agent-2",
  botName: "Amministrazione",
  userName: "Marta Bianchi",
  sourceAuthorName: null,
  toolName: "write",
  startedByPerson: true,
  originType: "person",
  routineName: null,
  createdAt: date,
  sourceThreadId: "thread-2",
  sourceMessageId: "message-0",
  ...changes,
});
const three = [
  receipt(),
  receipt({
    id: "receipt-1",
    botName: "Legale",
    startedByPerson: false,
    originType: "routine",
    routineName: "Scadenze dei contratti",
    sourceThreadId: null,
    sourceMessageId: null,
    createdAt: "2026-11-15T06:00:00Z",
  }),
  receipt({
    id: "receipt-2",
    botName: null,
    createdAt: "2026-11-12T12:00:00Z",
    sourceThreadId: null,
    sourceMessageId: null,
  }),
];
const eight = [
  ...three,
  receipt({
    id: "receipt-3",
    botName: "Legale",
    sourceThreadId: "thread-1",
    createdAt: "2026-11-12T10:00:00Z",
  }),
  receipt({
    id: "receipt-4",
    startedByPerson: false,
    originType: "external",
    sourceThreadId: null,
    sourceMessageId: null,
    createdAt: "2026-11-09T10:00:00Z",
  }),
  ...Array.from({ length: 3 }, (_, index) =>
    receipt({ id: `older-${index}`, createdAt: "2026-11-08T10:00:00Z" }),
  ),
];
function content(kind: "normal" | "replaced" | "confirmed") {
  return `Detto da: Marta Bianchi\nQuando: 2026-11-12\n\n# Cliente Officine Rossi\n\nOfficina meccanica di Brescia, cliente dal 2019, con un contratto di assistenza annuale.\n\n## Accordi in corso\n\nIl rapporto è regolato dal [Contratto di assistenza 2026](contratto.md), rinnovato a gennaio. Gli interventi urgenti vanno confermati per iscritto entro il giorno dopo.\n\n## Da ricordare\n\n- Il referente è il signor Aldo Rossi: preferisce essere chiamato prima di ricevere una lettera.\n${kind === "replaced" ? "- Il cliente paga a 30 giorni dalla fattura.\n- ~~Il cliente paga a 60 giorni dalla fattura.~~\n  Sostituito il 14 novembre, deciso da Marta Bianchi" : `- Il cliente paga a 60 giorni dalla fattura.${kind === "confirmed" ? "\n  Confermato il 14 novembre da Marta Bianchi" : ""}`}\n- Dopo due solleciti senza risposta si applica la [Regola sui solleciti](../amministrazione/regola.md), mai prima.`;
}
async function openShell(
  page: Page,
  {
    count = 3,
    kind = "normal",
    dark = false,
    longName = false,
    wrappingLink = false,
  }: {
    count?: number;
    kind?: "normal" | "replaced" | "confirmed";
    dark?: boolean;
    longName?: boolean;
    wrappingLink?: boolean;
  } = {},
) {
  await page.clock.setFixedTime(new Date("2026-11-16T11:00:00Z"));
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light", reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.setItem("rakazo.uiLocale", "it");
    localStorage.setItem("rakazo:space-id", "receipt-space");
  });
  const documents = [
    [
      "legale/cliente.md",
      wrappingLink
        ? `${content(kind)}\n\n- Consulta la [Regola sui solleciti delle fatture concordata](../amministrazione/regola.md).`
        : content(kind),
    ],
    ["legale/contratto.md", "# Contratto di assistenza 2026\n\nAccordo inventato."],
    ["legale/lezioni.md", "# Lezioni di Legale\n\n[Cliente](cliente.md)"],
    ["amministrazione/fatture.md", "# Fatture Officine Rossi\n\n[Cliente](../legale/cliente.md)"],
    ["amministrazione/regola.md", "# Regola sui solleciti\n\nIndicazioni inventate."],
    ["amministrazione/beta.md", "# Fornitore Beta Spa\n\n[Cliente](../legale/cliente.md)"],
  ].map(([path, content]) => ({
    ...parseMemorySheet(path!, content!),
    agentName: path!.startsWith("legale") ? "Legale" : "Amministrazione",
    content: content!,
    color: path!.startsWith("legale") ? "#2A92FE" : "#00C972",
    revision: "1",
    updatedAt: date,
  }));
  let receipts = count === 0 ? [] : count === 8 ? eight : three;
  if (longName)
    receipts = receipts.map((row, index) =>
      index === 0
        ? {
            ...row,
            botName: "Amministrazione e gestione dei contratti e delle fatture dello studio",
          }
        : row,
    );
  let listCalls = 0;
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      json: {
        session: { id: "session-invented", userId: "marta", expiresAt: "2030-01-01T00:00:00Z" },
        user: {
          id: "marta",
          name: "Marta Bianchi",
          email: "marta@example.test",
          emailVerified: true,
          createdAt: date,
          updatedAt: date,
        },
      },
    }),
  );
  await page.route("**/rpc/**", async (route) => {
    const name = new URL(route.request().url()).pathname.replace("/rpc/", "");
    const input = route.request().postDataJSON()?.json ?? {};
    let result: unknown;
    switch (name) {
      case "bootstrap":
        result = {
          me,
          bots,
          groups: [],
          botSections: [],
          archivedBots: [],
          archivedGroups: [],
          thread: null,
          routines: [],
          spaces: [],
        };
        break;
      case "me":
        result = me;
        break;
      case "consultant/status":
        result = { consultant: false };
        break;
      case "memorySheets/list":
        result = { sheets: documents, skipped: 0 };
        break;
      case "memorySheets/read":
        result = documents.find((sheet) => sheet.path === input.path);
        break;
      case "memorySheets/write": {
        const index = documents.findIndex((sheet) => sheet.path === input.path);
        documents[index] = {
          ...documents[index]!,
          ...parseMemorySheet(input.path, input.content),
          content: input.content,
          revision: "2",
        };
        receipts = [
          receipt({ id: "saved", botName: null, sourceThreadId: null, sourceMessageId: null }),
          ...receipts,
        ];
        result = documents[index];
        break;
      }
      case "memoryReceipts/list":
        listCalls++;
        result = { receipts };
        break;
      case "spaces/list":
        result = {
          current: {
            id: "receipt-space",
            name: "Spazio di prova",
            bots,
            groups: [],
            externalConversations: [],
            botSections: [],
          },
          spaces: [],
        };
        break;
      case "bots/list":
        result = bots;
        break;
      case "groups/list":
      case "bots/listArchived":
      case "groups/listArchived":
      case "routines/list":
      case "personCalls/unread":
      case "personCalls/list":
        result = [];
        break;
      case "spaces/members/list":
        result = { spaceName: "Spazio di prova", members: [], canManage: false };
        break;
      case "chatModels/get":
        result = {
          choice: null,
          effective: null,
          defaultModel: null,
          defaultFromAgent: false,
          noticeId: null,
          unavailableModel: null,
          connections: [],
        };
        break;
      case "awaySummary/get":
        result = { since: date, asOf: date, hasMore: false, rows: [] };
        break;
      case "preferences/get":
        result = {};
        break;
      default:
        if (name.startsWith("analytics/") || name.startsWith("notifications/"))
          result = { ok: true };
        else {
          await route.fulfill({
            status: 404,
            json: {
              json: { code: "NOT_FOUND", message: "No synthetic response for this procedure" },
            },
          });
          return;
        }
    }
    await route.fulfill({ json: { json: result } });
  });
  await page.goto("/app/memory");
  if (page.viewportSize()!.width < 768)
    await page.locator(".memory-tree-sheet").filter({ hasText: "Cliente Officine Rossi" }).click();
  await expect(page.locator(".koala-memory-receipt-history")).toBeVisible();
  if (count > 0) {
    await expect(page.locator(".koala-memory-receipt-latest")).toContainText(
      `${receipts[0]?.botName} per Marta Bianchi`,
    );
    await expect(page.locator(".koala-memory-receipt-row time").first()).toHaveText("oggi 10:42");
    await expect(page.locator(".koala-memory-receipt-row").nth(1)).toContainText(
      "attività a orario «Scadenze dei contratti»",
    );
    await expect(page.locator(".koala-memory-receipt-row").nth(2)).toContainText("a mano");
  }
  await page.evaluate(() => document.fonts.ready);
  return { listCalls: () => listCalls };
}
async function capture(page: Page, name: string) {
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, `vero-${name}.png`) });
}
for (const [name, options] of [
  ["01-storia-tre-righe", {}],
  ["02-storia-piu-di-cinque", { count: 8 }],
  ["03-senza-storia", { count: 0 }],
  ["04-fatto-barrato", { kind: "replaced" }],
  ["07-scuro-storia", { dark: true, count: 8 }],
  ["08-scuro-fatto-barrato", { dark: true, kind: "replaced" }],
  ["09-fatto-confermato", { kind: "confirmed" }],
] as const)
  test(name, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1050 });
    const state = await openShell(page, options);
    await capture(page, name);
    expect(state.listCalls()).toBe(1);
    if ("count" in options && options.count === 8) {
      await expect(page.locator(".koala-memory-receipt-row")).toHaveCount(5);
      await page.getByRole("button", { name: "Mostra tutte" }).click();
      await expect(page.locator(".koala-memory-receipt-row")).toHaveCount(8);
      expect(state.listCalls()).toBe(1);
    }
    if ("kind" in options && options.kind)
      await expect(page.locator(".koala-memory-receipt-note")).toBeVisible();
  });
for (const width of [393, 375, 360])
  test(`narrow shell ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await openShell(page, { count: 8 });
    await page.locator(".koala-memory-receipt-history").scrollIntoViewIfNeeded();
    if (width === 393) await capture(page, "05-telefono-storia");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    for (const name of await page.locator(".koala-memory-receipt-name").all())
      expect(await name.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await openShell(page, { kind: "replaced" });
    await page.locator(".memory-reader").evaluate((node) => {
      node.scrollTop = 0;
    });
    if (width === 393) await capture(page, "06-telefono-fatto-barrato");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
test("real shell refreshes history after a person saves", async ({ page }) => {
  const state = await openShell(page);
  await page.getByRole("button", { name: "Modifica", exact: true }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.locator(".koala-memory-receipt-row").first()).toContainText("Marta Bianchi");
  await expect(page.locator(".koala-memory-receipt-row").first()).toContainText("a mano");
  expect(state.listCalls()).toBe(2);
});

test("long agent names wrap while the time remains visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await openShell(page, { longName: true });
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 852 });
    const row = page.locator(".koala-memory-receipt-row").first();
    await row.scrollIntoViewIfNeeded();
    for (const part of [".koala-memory-receipt-name", "time"]) {
      expect(await row.locator(part).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
        true,
      );
    }
    expect(await row.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});

test("receipt message links share a right column before the time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await openShell(page, { count: 8 });
  for (const width of [1440, 393, 360]) {
    await page.setViewportSize({ width, height: 852 });
    const links = await page.locator(".koala-memory-receipt-message").evaluateAll((nodes) =>
      nodes.map((node) => ({
        right: node.getBoundingClientRect().right,
        time: node.nextElementSibling!.getBoundingClientRect().x,
      })),
    );
    expect(
      Math.max(...links.map((link) => link.right)) - Math.min(...links.map((link) => link.right)),
    ).toBeLessThan(1);
    for (const link of links) expect(link.time - link.right).toBeCloseTo(10, 0);
  }
});
for (const width of [393, 360])
  test(`sheet links wrap within the sentence at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await openShell(page, { wrappingLink: true });
    const link = page
      .locator(".memory-inline-link")
      .filter({ hasText: "Regola sui solleciti delle fatture concordata" });
    const rectangles = await link.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].map(({ y }) => y);
    });
    expect(new Set(rectangles).size).toBeGreaterThan(1);
    const precedingY = await link.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node.previousSibling!);
      return range.getClientRects()[0]!.y;
    });
    expect(rectangles[0]).toBe(precedingY);
    await capture(page, `rifinitura-link-${width}`);
    await page.locator(".koala-memory-receipt-history").scrollIntoViewIfNeeded();
    await capture(page, `rifinitura-ricevute-${width}`);
  });
