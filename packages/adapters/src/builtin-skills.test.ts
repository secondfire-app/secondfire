import { describe, expect, it } from "vitest";
import { BUILTIN_AGENT_SKILLS, RAKAZO_DOCS_URLS } from "./builtin-skills.js";

describe("built-in product documentation", () => {
  it("offers no upstream documentation or automatically trusted URLs", () => {
    expect(RAKAZO_DOCS_URLS).toEqual([]);
    expect(BUILTIN_AGENT_SKILLS.some((skill) => skill.name === "Rakazo")).toBe(false);
    expect(JSON.stringify(BUILTIN_AGENT_SKILLS)).not.toMatch(/rakazo\.com|elie222/);
    expect(BUILTIN_AGENT_SKILLS.some((skill) => skill.name === "Interrogate")).toBe(true);
  });
});
