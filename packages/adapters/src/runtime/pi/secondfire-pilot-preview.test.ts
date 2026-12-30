import { expect, it } from "vitest";
import { PILOT_CUT } from "../../runs/tools/freefall/pilot-work.prompt.js";
import { ToolResultRecovery } from "../context/tool-result-recovery.js";
import { TOOL_RESULT_TEXT_LIMIT } from "./pi-runtime-limits.js";
import { serializeToolResult } from "./tools/pi-runtime-tool-result.js";

const page = { text: `Inizio${'🌻"\n'.repeat(5000)}Esito finale` };
const result = { v: 2, ok: false, uncertain: true, stopped: true, page };

it.each(["current", "retrieval"] as const)(
  "keeps both ends and uncertainty with %s",
  (strategy) => {
    const text = serializeToolResult(result, strategy, "pilot_work", {});
    expect(text.length).toBeLessThanOrEqual(TOOL_RESULT_TEXT_LIMIT);
    const shown = JSON.parse(text);
    expect(shown).toMatchObject({ uncertain: true, stopped: true, about_page: PILOT_CUT });
    expect(shown.page.text).toMatch(/^Inizio.*\n\[…\]\n.*Esito finale$/su);
    expect(shown.page.text.isWellFormed()).toBe(true);
  },
);

it("offers the whole filtered report to recovery before shortening a wrapped call", () => {
  const recovery = new ToolResultRecovery();
  const preview = serializeToolResult(
    result,
    "current",
    "use_tool",
    { name: "pilot_work" },
    undefined,
    (text) => {
      recovery.offer("job", text);
      return recovery.notice("job", text);
    },
  );
  const id = preview.match(/id "([^"]+)"/)?.[1];
  expect(id).toBeDefined();
  let kept = "";
  let offset: number | undefined = 0;
  do {
    const part = JSON.parse(recovery.read({ id, offset }));
    kept += part.text;
    offset = part.nextOffset;
  } while (offset !== undefined);
  expect(kept).toBe(JSON.stringify(result));
  expect(preview).toContain('\n{"v":2,');
  expect(preview.length).toBeLessThanOrEqual(TOOL_RESULT_TEXT_LIMIT);
  expect(preview).toContain("Esito finale");
});
