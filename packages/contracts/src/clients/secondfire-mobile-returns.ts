/** Fixed destinations registered by the Secondfire app. No provider controls the scheme. */
export const secondfireMobileReturns = {
  sso: ["secondfire://sign-in", "secondfire://account"],
  calendar: "secondfire://meeting-calendar-oauth",
  mcp: "secondfire://mcp-oauth",
} as const;
