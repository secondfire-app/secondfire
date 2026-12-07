const pageIds = [
  "guida",
  "koala-news",
  "koala-aspetto",
  "koala-models",
  "koala-permissions",
  "koala-projects",
  "koala-chats",
  "koala-teams",
];
export const isPilotPage = (id: string | undefined) => id !== undefined && pageIds.includes(id);
export const isLocalNavLink = (id: string | undefined) =>
  isPilotPage(id) || id === "koala-memoria" || id === "koala-officina";
