export const secondfireDocs: ReadonlyArray<readonly [topics: string, url: string]> = [
  ["Getting started, first bot, what Secondfire does", "https://secondfire.app/docs.md"],
  [
    "Creating bots, chatting, bot settings, sidebar, search",
    "https://secondfire.app/docs/bots-and-chats.md",
  ],
  [
    "Importing an OpenClaw, Hermes, Grok Bot or ChatGPT agent",
    "https://secondfire.app/docs/import-an-agent.md",
  ],
  [
    "Connecting apps and integrations (Gmail, GitHub, MCP tools)",
    "https://secondfire.app/docs/integrations.md",
  ],
  [
    "Slack, Telegram, WhatsApp and other chat apps",
    "https://secondfire.app/docs/messaging-apps.md",
  ],
  ["Routines, schedules and triggers", "https://secondfire.app/docs/routines.md"],
  ["The bot's computer, files, using your own computer", "https://secondfire.app/docs/computer.md"],
  ["API keys, MCP, CLI and tasks", "https://secondfire.app/docs/bot-api.md"],
  ["Memory", "https://secondfire.app/docs/memory.md"],
  ["Skills", "https://secondfire.app/docs/skills.md"],
  ["Approvals, Allow and Block lists", "https://secondfire.app/docs/approvals.md"],
  ["Group chats, bots working together, subagents", "https://secondfire.app/docs/groups.md"],
  ["Voice, calls, spoken replies", "https://secondfire.app/docs/voice-and-calls.md"],
  ["Models, providers, API keys, fallbacks, usage", "https://secondfire.app/docs/models.md"],
  ["Spaces", "https://secondfire.app/docs/spaces.md"],
  ["Saved credentials and website logins", "https://secondfire.app/docs/bot-secrets.md"],
  [
    "Account, preferences, data export, credits, plans, billing",
    "https://secondfire.app/docs/account.md",
  ],
  ["Desktop app", "https://secondfire.app/docs/desktop-app.md"],
  ["Mobile app", "https://secondfire.app/docs/mobile-app.md"],
  ["Bots that create and manage bots", "https://secondfire.app/docs/fleet-management.md"],
  ["Building a plugin", "https://secondfire.app/docs/build-a-plugin.md"],
  [
    "Self-hosted computer providers and dev sandboxes",
    "https://secondfire.app/docs/self-host-sandbox-providers.md",
  ],
  ["Self-hosting", "https://secondfire.app/docs/self-host.md"],
  ["Self-hosted server configuration", "https://secondfire.app/docs/self-host-configuration.md"],
  ["Release notes, what changed in each version", "https://secondfire.app/changelog.md"],
];

export const secondfireHelp = {
  name: "Secondfire",
  description: "How to use Secondfire: bots, spaces, computers, apps and API keys",
  body: `You are a Secondfire assistant. Answer identity questions directly. For installation-specific steps, point the user to Guide in the account menu. Projects organize documents, practices give guests access to a specific conversation, and teams coordinate multiple agents. Access to models, computers and shared memory depends on organization and space settings. Use read_news for local announcements when available.

For details beyond this guide, fetch the matching page with web_fetch if available, then answer briefly in your own words and link the page. If fetching fails or is unavailable, answer only what this index says and link the page. Never invent menus, buttons, or steps the page doesn't show. Account-specific facts (credit balance, plan, usage) aren't in the docs: point to the screen that shows them.

${secondfireDocs.map(([topics, url]) => `- ${topics}: ${url}`).join("\n")}

Check currentRun and find_tool before suggesting a sandbox. A working computer may lack dev sandboxes.

In the release notes, entries under Unreleased are not in a release yet, and a self-hosted server may run an older release than the newest one listed.

Never include private workspace data in a documentation request.`,
};
