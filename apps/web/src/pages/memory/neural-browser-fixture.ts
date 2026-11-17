import type { Page } from "@playwright/test";
import type { MemorySheetDocument } from "@rakazo/contracts";

/** Invented responses through the real application shell; no service or customer files. */
export async function openMemoryShell(page: Page, count = 60, agents = 3, theme = "light") {
  const names = [
    "Legale",
    "Amministrazione",
    "Koala Manager",
    "Acquisti",
    "Vendite",
    "Personale",
    "Produzione",
    "Qualità",
  ].slice(0, agents);
  const colors = [
    "#2A92FE",
    "#00C972",
    "#FF781C",
    "#9A76FA",
    "#EF5882",
    "#20B7BB",
    "#C19A43",
    "#728699",
  ];
  const counts =
    count === 60 && agents === 3
      ? [22, 22, 16]
      : count === 8 && agents === 3
        ? [4, 3, 1]
        : names.map((_, i) => Math.floor(count / agents) + Number(i < count % agents));
  const sheets: MemorySheetDocument[] = [];
  names.forEach((name, agent) => {
    const folder = `agent-${agent}`;
    for (let i = 0; i < counts[agent]!; i++) {
      const title =
        i === 0
          ? `Lezioni di ${name}`
          : agent === 0 && i === 1
            ? "Cliente Officine Rossi"
            : i % 5 === 1
              ? `Cliente inventato ${agent}-${i}`
              : `Accordo inventato ${agent}-${i}`;
      const body =
        "Officina meccanica di Brescia, cliente dal 2019. Il rapporto è regolato dal contratto di assistenza 2026, rinnovato a gennaio. Gli interventi urgenti vanno confermati per iscritto entro il giorno dopo.\n\n## Da ricordare\n\nTutti i dati di questa prova sono inventati.";
      sheets.push({
        path: `${folder}/${i ? `foglio-${i}` : "lezioni"}.md`,
        folder,
        agentName: name,
        title,
        description: "",
        saidBy: "Marta Bianchi",
        saidAt: "2026-11-12",
        updatedAt: "2026-11-16",
        revision: "1",
        color: colors[agent]!,
        body,
        content: `# ${title}\n\n${body}`,
        links: [],
      });
    }
  });
  for (const [index, sheet] of sheets.entries()) {
    const own = sheets.filter((item) => item.folder === sheet.folder);
    const local = own.indexOf(sheet);
    sheet.links = [
      ...new Set([
        ...(local % 2 && own[0] ? [own[0].path] : []),
        ...[1, 3].map((offset) => own[(local + offset) % own.length]!.path),
        ...(index % 13 === 0 && sheets.length > 1
          ? [sheets[(index + own.length) % sheets.length]!.path]
          : []),
      ]),
    ].filter((path) => path !== sheet.path);
  }
  const me = {
    userId: "invented-user",
    spaceId: "invented-space",
    name: "Marta Bianchi",
    email: "marta@example.test",
    memorySheetsEnabled: true,
    labs: [],
    labsAvailable: [],
    ticketBoardEnabled: false,
    phoneCallsEnabled: false,
    navLinks: [],
    isDeploymentOwner: false,
    isAdmin: false,
    needsModel: false,
    defaultProvider: null,
    defaultModel: null,
    hostCredentialProvider: null,
    hostCredentialSource: null,
    computerHost: null,
    canChooseHostComputer: false,
    sandboxProvider: "none",
    computerSettingsEnabled: false,
    avatarStyle: "logo",
    timezone: "Europe/Rome",
    locale: "it",
    billingEnabled: false,
  };
  const bots = names.map((name, i) => ({
    id: `invented-bot-${i}`,
    spaceId: me.spaceId,
    name,
    title: "",
    description: "Agente inventato",
    instructions: "",
    color: colors[i],
    avatarSet: "logo",
    notifyOnFinish: false,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    unread: false,
    parentBotId: null,
    memoryScope: null,
    threadId: `invented-thread-${i}`,
    preview: "",
    status: "idle",
    computerMode: "none",
    updatedAt: "2026-11-16",
    createdAt: "2026-11-16",
    voiceId: null,
    autoSpeak: false,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    webhookConfigured: false,
    spawnKey: null,
  }));
  const spaces = [
    {
      id: me.spaceId,
      name: "Officine Rossi",
      isDefault: true,
      hasContent: true,
      bots,
      groups: [],
      externalConversations: [],
      botSections: [],
    },
  ];
  const bootstrap = {
    me,
    bots,
    groups: [],
    botSections: [],
    archivedBots: [],
    archivedGroups: [],
    thread: null,
    routines: [],
    spaces,
  };
  const requests: string[] = [];
  await page.addInitScript(
    ({ theme }) => {
      localStorage.setItem("rakazo.uiLocale", "it");
      localStorage.setItem("rakazo.uiAppearance", theme);
    },
    { theme },
  );
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!url.hostname.match(/^(127\.0\.0\.1|localhost)$/)) return route.abort();
    if (url.pathname === "/api/auth/get-session")
      return route.fulfill({
        json: {
          user: { id: me.userId, name: me.name, email: me.email, emailVerified: true },
          session: { id: "invented-session", userId: me.userId, expiresAt: "2099-01-01T00:00:00Z" },
        },
      });
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({
        json: { billing: false, emailAndPassword: true, google: false, apple: false },
      });
    if (!url.pathname.startsWith("/rpc/")) return route.continue();
    const method = url.pathname.slice(5);
    requests.push(method);
    const input = route.request().postDataJSON()?.json ?? {};
    let data: unknown = null;
    if (method === "bootstrap") data = bootstrap;
    else if (method === "consultant/status") data = { consultant: false };
    else if (method === "me" || method.startsWith("preferences/")) data = me;
    else if (method === "spaces/list")
      data = { spaces, current: { bots, botSections: [], groups: [] } };
    else if (method === "koalaChats/list")
      data = {
        chats: [],
        agents: bots.map(({ id, name }) => ({ id, name, canCreate: true })),
        multiPerson: false,
        company: { name: "Officine Rossi", managers: [me.name] },
        privacy: { policy: "nobody", readers: [] },
      };
    else if (method === "memorySheets/list") data = { sheets, skipped: 0 };
    else if (method === "memoryReceipts/list") data = { receipts: [] };
    else if (method === "memorySheets/read")
      data = sheets.find((sheet) => sheet.path === input.path);
    else if (
      method === "agentSkills/list" ||
      method.endsWith("/list") ||
      method.endsWith("/listArchived")
    )
      data = [];
    else if (method === "messaging/status") data = { enabled: false, providers: [] };
    else if (method === "voice/status") data = { ready: false };
    else if (method === "memorySheets/write") {
      const sheet = {
        ...sheets[0],
        path: input.path,
        content: input.content,
        title: input.content.split("\n")[0].replace(/^#\s*/, ""),
        body: input.content,
      };
      data = sheet;
    }
    return route.fulfill({ json: { json: data } });
  });
  await page.goto("/app/memory");
  await page.evaluate((theme) => {
    document.documentElement.dataset.theme = theme;
  }, theme);
  return { sheets, requests };
}
