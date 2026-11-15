/** Lists refresh on entry and focus; only an open document polls, while the tab is visible. */
export const consultantRefresh = {
  refetchOnWindowFocus: "always",
  refetchOnReconnect: false,
} as const;
export const consultantDocumentRefresh = {
  ...consultantRefresh,
  refetchInterval: 60_000,
  refetchIntervalInBackground: false,
} as const;
