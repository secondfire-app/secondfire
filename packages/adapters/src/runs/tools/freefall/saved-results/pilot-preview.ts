import { USE_TOOL } from "../../../../tools/bridge-tool-names.js";
import { PILOT_CUT } from "../pilot-work.prompt.js";
import { PILOT_RESULT_MARK } from "./pilot-result.js";

/** Only the preview is shortened. Recovery keeps the original filtered report of this call. */
export function pilotPreview(
  name: string,
  args: Record<string, unknown>,
  text: string,
  limit: number,
  notice?: string,
) {
  if (name !== "pilot_work" && !(name === USE_TOOL && args.name === "pilot_work")) return;
  const report = JSON.parse(text);
  if (report?.v !== PILOT_RESULT_MARK.v || typeof report.page?.text !== "string") return;
  const lead = notice ? `${notice}\n` : "";
  const words = Array.from<string>(report.page.text);
  const preview = (count: number) => {
    const half = Math.floor(count / 2);
    report.page.text = `${words.slice(0, half).join("")}\n[…]\n${words.slice(words.length - count + half).join("")}`;
    report.about_page = PILOT_CUT;
    return lead + JSON.stringify(report);
  };
  // Count escaped JSON and leave the action history and any uncertainty intact.
  let low = 0;
  let high = Math.min(words.length, limit);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (preview(mid).length <= limit) low = mid;
    else high = mid - 1;
  }
  return low ? preview(low) : undefined;
}
