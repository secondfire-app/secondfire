import type { HomeCall, HomeCallCursor, HomeCallPage } from "@secondfire/contracts";
import type { HomeJob } from "./home-jobs.js";

/** Only show a count once every page was readable. A refusal invalidates earlier pages too. */
export async function readPhoneFollowUps(
  read: (before?: HomeCallCursor) => Promise<HomeCallPage | null>,
) {
  const followUps: HomeCall[] = [];
  const unanswered: HomeCall[] = [];
  const live: HomeCall[] = [];
  const seen = new Set<string>();
  let before: HomeCallCursor | undefined;
  do {
    const page = await read(before);
    if (!page) return null;
    for (const call of page.calls) {
      if (seen.has(call.callId)) continue;
      seen.add(call.callId);
      switch (call.status) {
        case "follow_up":
        case "change":
          followUps.push(call);
          break;
        case "busy":
        case "no_answer":
          unanswered.push(call);
          break;
        default:
          live.push(call);
      }
    }
    before = page.before;
  } while (before);
  return { followUps, unanswered, live };
}

/** A live telephone call replaces its own job in place. It can start before the run list arrives. */
export function phoneWork(jobs: HomeJob[], live: HomeCall[] = []): (HomeJob | HomeCall)[] {
  if (!live.length) return jobs;
  const byRun = new Map(live.map((call) => [call.runId, call]));
  const inJobs = new Set(jobs.map((job) => job.run.runId));
  return [
    ...live.filter((call) => !inJobs.has(call.runId)),
    ...jobs.map((job) => byRun.get(job.run.runId) ?? job),
  ];
}
