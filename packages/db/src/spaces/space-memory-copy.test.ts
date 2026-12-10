import { expect, it } from "vitest";
import { newAccountMemoryContent, newSpaceMemoryContent } from "./space-memory-copy.js";

it("writes Italian space memory only as the default for a new space", () => {
  expect(newSpaceMemoryContent).toBe("# Memoria dello spazio\n\n");
  expect(newAccountMemoryContent).toBe(
    "# Memoria dello spazio\n\nQui stanno le preferenze e il contesto di questo spazio.\n",
  );
  expect(newSpaceMemoryContent).not.toContain("Space memory");
  expect(newAccountMemoryContent).not.toContain("Preferences and context");
});
