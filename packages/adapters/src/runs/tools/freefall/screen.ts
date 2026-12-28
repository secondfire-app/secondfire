import { createHash } from "node:crypto";
import type { ComputerRef } from "@secondfire/adapter-kit";
import type { FreefallLogin, FreefallPlan, FreefallScreen } from "@secondfire/contracts";
import { FreefallScreenGesture } from "@secondfire/contracts";
import { deadlineSignal, isRecord } from "@secondfire/core";
import type { RunContext } from "../../assembly/run-context.js";
import { savedLogin } from "./login.js";
import { screenTask } from "./navigation.prompt.js";
import { pilotSession } from "./pilot-choice.js";
import type { Planner } from "./planner.js";
import { freefallModel, planner } from "./planner.js";
import { SCREEN_CHANGED } from "./secondfire-engine.prompt.js";

type Policy = NonNullable<FreefallPlan["screen"]>;

// Only a successful login can place the corresponding marker in the isolated
// browser world. Replacing the vault item or the run invalidates that marker.
export async function screenPolicy(
  ctx: RunContext,
  site: string,
  settings: FreefallScreen,
  scope: string,
  pin?: FreefallLogin,
) {
  const { readOnlyLogin, ...policy } = settings;
  if (
    pin &&
    (pin.credentialId !== readOnlyLogin.credentialId || pin.savedAt !== readOnlyLogin.savedAt)
  )
    throw new Error("Screen unavailable");
  const row = await savedLogin(ctx, site, readOnlyLogin.name, readOnlyLogin);
  if (!row) throw new Error("Screen unavailable");
  const session = createHash("sha256")
    .update(JSON.stringify([scope, row.id, row.updatedAt.toISOString()]))
    .digest("hex");
  return { session, ...policy };
}

export async function runScreen(
  ctx: RunContext,
  computer: ComputerRef,
  plan: FreefallPlan,
  screen: Policy,
  check: () => Promise<boolean>,
  connect = openScreen,
) {
  const start = performance.now();
  const expiresAt = Math.min(plan.expiresAt, Date.now() + screen.maxSeconds * 1000);
  const done = new AbortController();
  const signal = AbortSignal.any([
    deadlineSignal(Math.max(0, expiresAt - Date.now()), ctx.context.signal),
    done.signal,
  ]);
  const times: number[] = [];
  let previous = start;
  let session: Planner | undefined;
  const stop = () => {
    session?.close();
    session = undefined;
  };
  try {
    const { site, company, ref, label, record, verdict, fingerprint } = plan;
    const pilot = await pilotSession(ctx);
    session = await connect(ctx, signal, label, () => done.abort());
    signal.throwIfAborted();
    signal.addEventListener("abort", stop, { once: true });
    for await (const line of session.lines) {
      signal.throwIfAborted();
      const packet: unknown = JSON.parse(line);
      if (!isRecord(packet)) break;
      const gesture =
        packet.status === "gesture" ? FreefallScreenGesture.parse(packet.gesture) : undefined;
      const revision = packet.revision;
      if (gesture) {
        if (
          typeof revision !== "number" ||
          !Number.isSafeInteger(revision) ||
          revision < 0 ||
          times.length >= 32 ||
          (gesture.kind === "press" && screen.forbiddenKeys.includes(gesture.key))
        )
          break;
      } else if (packet.status !== "capture") break;
      if (!(await check()) || !(await pilot()) || Date.now() >= expiresAt) break;
      signal.throwIfAborted();
      const view = await ctx.deps.sandbox.pageBrowser!(
        computer,
        {
          command: "freefall",
          permission: "once",
          site,
          company,
          label,
          ref,
          proposal: { record, verdict, fingerprint, expiresAt },
          screen: {
            ...screen,
            ...(gesture && typeof revision === "number" && { gesture, revision }),
          },
        },
        { ...ctx.context, signal },
      );
      signal.throwIfAborted();
      if (view.error === "freefall_pixels_changed")
        return {
          ok: false,
          completed: 0,
          freefallStopped: true,
          stopped: true,
          uncertain: true,
          error: SCREEN_CHANGED,
          newConfirmationRequired: true,
        };
      if (
        !view.ok ||
        view.error ||
        view.uncertain ||
        view.verified !== true ||
        !(await check()) ||
        !(await pilot()) ||
        Date.now() >= expiresAt
      )
        break;
      signal.throwIfAborted();
      if (gesture) {
        const now = performance.now();
        times.push(Math.round(now - previous));
        previous = now;
      }
      // The approved effect covers one destination. Keep the gesture count in timings only.
      if (view.completed === 1 && times.length)
        return { ok: true, verified: true, completed: 1, record };
      if (view.completed !== 0) break;
      if (gesture) session.send({ verified: true });
      else {
        const frames = view.navigationFrames;
        if (frames?.length !== 2) break;
        session.send({ frames });
      }
    }
    throw new Error("Screen unavailable");
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    done.abort();
    process.stderr.write(
      `${JSON.stringify({ category: "freefall.navigation", mode: "screen", firstMs: times[0] ?? null, actionMs: times, totalMs: Math.round(performance.now() - start), completed: times.length })}\n`,
    );
  }
}

async function openScreen(ctx: RunContext, signal: AbortSignal, title: string, fail: () => void) {
  const model = await freefallModel(ctx, signal, fail);
  if (!model) throw new Error("Screen unavailable");
  return planner(signal, { ...model, screen: true, task: screenTask(title) });
}
