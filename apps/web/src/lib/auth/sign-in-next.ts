import {
  ACCOUNT_EXPORT_PAGE_PATH,
  ACCOUNT_IMPORT_PAGE_PATH,
  API_KEYS_PAGE_PATH,
  BOT_MCP_CONSENT_PATH,
  COMPUTER_SIGN_IN_CALLBACK_PATH,
} from "@secondfire/contracts";
import { isBotChatRouteId } from "@secondfire/core";
// SECONDFIRE: practices
import {
  isLocalNavLink,
  isWorkspaceNavLink,
  navLinkId,
  PRACTICE_INVITE_PATH,
  PRACTICE_PAGE_PATH,
} from "@secondfire/secondfire-guide/nav-links";

export const MCP_OAUTH_CALLBACK_PATH = "/mcp/oauth/callback";
export const SLACK_INSTALL_CALLBACK_PATH = "/messaging/slack/callback";

// The shared Pages list or a single Page review.
const PAGE_REVIEW_PATH = /^\/review(?:\/[A-Za-z0-9_-]{1,200})?\/?$/;

// A page open on its own, as a browser installs it, in the Space it belongs to.
/** A Space id as a page app's address carries it. */
export const PAGE_APP_SPACE_ID = /^[A-Za-z0-9_-]{1,200}$/;
const PAGE_APP_PATH = /^\/page\/[A-Za-z0-9_-]{1,200}(?:\/print)?(?:\?space=[A-Za-z0-9_-]{1,200})?$/;

/** Where a team-chat conversation's waiting requests are answered, with the Space it is in. */
// SECONDFIRE: practices
const CONVERSATION_ASKS_PATH = /^\/app\/c\/[A-Za-z0-9_-]{1,200}(?:\?space=[A-Za-z0-9_-]{1,200})?$/;

// A Space invite link, an organization invitation's Join page, or a credit code to redeem.
const INVITE_PATH =
  /^\/(?:(?:invite|join)\/[A-Za-z0-9_-]{1,200}|redeem(?:\/[A-Za-z0-9_-]{1,64})?\/?)$/;

const BOT_CHAT_PREFIX = "/app/";
// SECONDFIRE: practices
const NAV_LINK_PREFIX = "/app/x/";
const NAV_LINK_SPACE_QUERY = /^spazio=[A-Za-z0-9_-]{1,200}$/;
const PRACTICE_QUERY =
  /^(?:pratica=[A-Za-z0-9_-]{1,200}(?:&spazio=[A-Za-z0-9_-]{1,200})?|spazio=[A-Za-z0-9_-]{1,200}&pratica=[A-Za-z0-9_-]{1,200})$/;

export function practiceInviteDestination(next: string | null): string | null {
  const prefix = [PRACTICE_PAGE_PATH, PRACTICE_INVITE_PATH] // SECONDFIRE: route-alias
    .map((path) => `${path}?`)
    .find((path) => next?.startsWith(path));
  return next && prefix && PRACTICE_QUERY.test(next.slice(prefix.length)) ? next : null;
}

function isPilotNavDestination(next: string) {
  if (!next.startsWith(NAV_LINK_PREFIX)) return false;
  const [segment, query, extra] = next.slice(NAV_LINK_PREFIX.length).split("?", 3);
  const id = segment === undefined ? undefined : navLinkId(segment); // SECONDFIRE: route-alias
  return (
    id !== undefined &&
    isLocalNavLink(id) &&
    extra === undefined &&
    (query === undefined ||
      (isWorkspaceNavLink(id) && NAV_LINK_SPACE_QUERY.test(query)) ||
      practiceInviteDestination(next))
  );
}

function isPlansDestination(next: string) {
  return next.startsWith("/app?") && new URLSearchParams(next.slice("/app?".length)).has("plans");
}

function isMcpConsentDestination(next: string) {
  return next.startsWith(`${BOT_MCP_CONSENT_PATH}?`);
}

/** The page sign-in or sign-up may return to; anything else is ignored, so `next` can't redirect off the app. */
export function signInNext(next: string | null): string | null {
  if (!next) return null;
  // A connector sign-in started on another device lands here signed out; finish it after sign-in.
  if (
    next === "/integrations/setup" ||
    next === ACCOUNT_EXPORT_PAGE_PATH ||
    next === ACCOUNT_IMPORT_PAGE_PATH ||
    next === API_KEYS_PAGE_PATH ||
    next === "/admin" ||
    next === "/admin/plugins" ||
    next === "/admin/templates" ||
    next === "/admin/access" ||
    next === "/admin/defaults" ||
    // The model-connection email opens the connect step.
    next === "/onboarding/model" ||
    // The agent-import email opens the import.
    next === "/app?import" ||
    next === "/app?settings=general" || // SECONDFIRE: change-email
    isPlansDestination(next) ||
    isMcpConsentDestination(next) ||
    next.startsWith(`${MCP_OAUTH_CALLBACK_PATH}?`) ||
    next.startsWith(`${SLACK_INSTALL_CALLBACK_PATH}?`) ||
    next.startsWith(`${COMPUTER_SIGN_IN_CALLBACK_PATH}?`) ||
    INVITE_PATH.test(next) ||
    // SECONDFIRE: practices
    isPilotNavDestination(next) ||
    (next.startsWith(BOT_CHAT_PREFIX) && isBotChatRouteId(next.slice(BOT_CHAT_PREFIX.length))) ||
    PAGE_REVIEW_PATH.test(next) ||
    PAGE_APP_PATH.test(next) ||
    /^\/app\/g\/[A-Za-z0-9_-]{1,200}$/.test(next) || // SECONDFIRE: web-push
    CONVERSATION_ASKS_PATH.test(next)
  ) {
    return next;
  }
  return null;
}

// SECONDFIRE: practices
/** Where a new account starts, carrying a selected plan or practice invite into onboarding. */
export function newAccountDestination(next: string | null): string {
  if (next && (INVITE_PATH.test(next) || isMcpConsentDestination(next))) return next;
  // SECONDFIRE: practices
  const practice = practiceInviteDestination(next);
  if (practice) return `/onboarding?${new URLSearchParams({ next: practice })}`;
  return next && isPlansDestination(next)
    ? `/onboarding${next.slice("/app".length)}`
    : "/onboarding";
}
