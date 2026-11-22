import type { CDPSession, Page } from "@playwright/test";

// Koala fork, rispondere a un messaggio dal telefono: real touches for Chrome's iPhone
// emulation. They go through the browser's own input pipeline (`Input.dispatchTouchEvent`), so
// scrolling, the long press and the synthesized click behave as under a finger.

export type Point = { x: number; y: number };

export async function touchSession(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

async function send(session: CDPSession, type: string, point: Point | null) {
  await session.send("Input.dispatchTouchEvent", {
    type: type as "touchStart" | "touchMove" | "touchEnd",
    touchPoints: point ? [{ x: Math.round(point.x), y: Math.round(point.y), id: 1 }] : [],
  });
}

export const touchStart = (session: CDPSession, point: Point) => send(session, "touchStart", point);
export const touchMove = (session: CDPSession, point: Point) => send(session, "touchMove", point);
export const touchEnd = (session: CDPSession) => send(session, "touchEnd", null);

/** A finger that goes from one point to another in small steps, and lifts unless told to hold. */
export async function drag(
  page: Page,
  session: CDPSession,
  from: Point,
  to: Point,
  { steps = 8, hold = false }: { steps?: number; hold?: boolean } = {},
) {
  await touchStart(session, from);
  for (let step = 1; step <= steps; step += 1) {
    await touchMove(session, {
      x: from.x + ((to.x - from.x) * step) / steps,
      y: from.y + ((to.y - from.y) * step) / steps,
    });
    await page.waitForTimeout(16);
  }
  if (!hold) await touchEnd(session);
}

/** A finger that rests on a point, longer than the long press takes, then lifts. */
export async function longPress(page: Page, session: CDPSession, point: Point, ms = 650) {
  await touchStart(session, point);
  await page.waitForTimeout(ms);
  await touchEnd(session);
}

export async function tap(page: Page, session: CDPSession, point: Point) {
  await touchStart(session, point);
  await page.waitForTimeout(40);
  await touchEnd(session);
}
