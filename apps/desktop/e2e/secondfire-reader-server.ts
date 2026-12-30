import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import {
  bundledRendererCandidates,
  bundledRendererHeaders,
  isRendererAssetMiss,
} from "../src/main/windows/renderer-assets.js";

/** A real PDF with a solid green page. A blank frame or the reader toolbar cannot match it. */
function fixture() {
  const commands = "0 1 0 rg 0 0 612 792 re f\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>",
    `<< /Length ${commands.length} >>\nstream\n${commands}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  let table = "xref\n0 5\n0000000000 65535 f \n";
  for (const [index, object] of objects.entries()) {
    table += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return `${pdf + table}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

const user = {
  id: "reader",
  name: "Reader",
  email: "reader@example.test",
  emailVerified: true,
};
const bot = {
  id: "quotes",
  title: "",
  ownerId: user.id,
  instructions: "",
  color: "blue",
  avatarSet: "organic",
  sectionId: null,
  archivedAt: null,
  runErrorId: null,
  updatedAt: "2026-01-03T10:00:00Z",
  createdAt: "2026-01-03T09:00:00Z",
  preview: "",
  access: "space",
  conversationMode: "shared",
  computerMode: "own",
  spaceId: "office",
  name: "Quotes",
  description: "Sales",
  threadId: "draft",
  status: "idle",
  threadStatus: "idle",
};
const space = {
  id: bot.spaceId,
  name: "Office",
  bots: [bot],
  groups: [],
  botSections: [],
  externalConversations: [],
};
const proposal = {
  id: "message:0",
  messageId: "message",
  threadId: bot.threadId,
  botId: bot.id,
  botName: bot.name,
  botAvatarColor: bot.color,
  seq: 1,
  groupId: null,
  groupName: null,
  blockIndex: 0,
  canAnswer: true,
  runId: "run",
  runStatus: "waiting_input",
  trigger: "user",
  status: "pending",
  kind: "ask",
  title: "Send the quote",
  createdAt: new Date().toISOString(),
  block: {
    kind: "ask",
    status: "pending",
    approvalEffectId: "approval",
    text: "Send the quote",
    detail: "Draft email",
    detailFormat: "text",
    actions: [
      { id: "allow", label: "Allow" },
      { id: "deny", label: "Deny" },
    ],
  },
};

const responses: Record<string, unknown> = {
  "/rpc/me": {
    userId: user.id,
    email: user.email,
    name: user.name,
    spaceId: space.id,
    labs: [],
    labsAvailable: ["dashboard"],
    navLinks: [],
    accountCreatedAt: "2026-01-01T10:00:00Z",
    timezone: "UTC",
    locale: "en",
    avatarStyle: "illustrated",
    botAvatarSet: "organic",
    dismissedChangelogIds: [],
  },
  "/rpc/spaces/list": {
    current: space,
    spaces: [{ ...space, isDefault: true, hasContent: true, botCount: 1 }],
    firstBotDue: false,
  },
  "/rpc/organizations/list": {
    activeOrganizationId: "team",
    organizations: [
      {
        id: "team",
        name: "Team",
        defaultSpaceId: space.id,
        spaceIds: [space.id],
        pausedSpaceIds: [],
      },
    ],
  },
  "/rpc/dashboard/list": {
    items: [proposal],
    pendingCount: 1,
    bots: [],
    home: { takeovers: [] },
  },
  "/rpc/dashboard/homeMail": {
    to: "customer@example.test",
    cc: "",
    bcc: "",
    subject: "Quote",
    body: "See the attached quote.",
    html: false,
    reply: false,
    attachments: [
      {
        name: "Quote.pdf",
        mimeType: "application/pdf",
        pages: 1,
        previewable: true,
        preview: {
          type: "application/pdf",
          base64: Buffer.from(fixture()).toString("base64"),
        },
      },
    ],
  },
  "/rpc/runs/list": { runs: [] },
  "/rpc/onboarding/checklist": { eligible: false, steps: [] },
  "/rpc/aiConsent/status": { scope: space.id, recipients: [] },
  "/rpc/notifications/preferences": {},
  "/rpc/voice/status": { configured: false, ready: false },
  "/api/monitoring/config": { dsn: null },
  "/api/auth/get-session": { user, session: { id: "local", userId: user.id } },
  "/api/secondfire/appearance": { theme: "system", agents: {} },
  "/api/secondfire/organization-memory/consent": { enabled: false, grants: [] },
};

/** Use the desktop build and the same response headers as an installed app. Only the data is local. */
export async function serveReader(root = path.resolve(import.meta.dirname, "../../web/dist")) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", origin);
    const route = url.pathname;
    const files = bundledRendererCandidates(
      root,
      url.href,
      origin,
      request.headers.accept?.includes("text/html") ?? false,
    );
    if (files) {
      for (const file of files) {
        try {
          const body = await readFile(file);
          response.writeHead(200, Object.fromEntries(bundledRendererHeaders(file, url.href)));
          response.end(body);
          return;
        } catch (error) {
          if (!isRendererAssetMiss(error)) throw error;
        }
      }
      response.writeHead(404);
      response.end();
      return;
    }
    request.resume();
    if (route.startsWith("/rpc/notifications/subscribe")) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(": ready\n\n");
      return;
    }
    const value =
      route === "/rpc/bootstrap"
        ? {
            me: responses["/rpc/me"],
            bots: [bot],
            groups: [],
            botSections: [],
            archivedBots: [],
            archivedGroups: [],
            thread: null,
            routines: [],
          }
        : route === "/rpc/routines/listForMentions"
          ? [{ botId: bot.id, routines: [] }]
          : responses[route];
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify(route.startsWith("/rpc/") ? { json: value ?? [], meta: [] } : (value ?? null)),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing reader port");
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
