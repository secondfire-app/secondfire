import { expect, it, vi } from "vitest";
import { chooseFocus, promptFocus } from "./onboarding.js";

type FocusFixture = {
  deps: Parameters<typeof promptFocus>[0];
  actor: Parameters<typeof promptFocus>[1];
};

export function testSecondfireOnboarding(
  focusFixture: () => FocusFixture,
  fixture: (catalog: unknown[]) => FocusFixture,
  posted: { blocks: unknown[] }[],
) {
  it.each([
    {
      disabled: "",
      choices: [
        { id: "day", letter: "A" },
        { id: "inbox", letter: "B" },
        { id: "research", letter: "C" },
        { id: "everything", letter: "D" },
      ],
    },
    {
      disabled: "mail,calendar,collections",
      choices: [
        { id: "day", letter: "A" },
        { id: "research", letter: "B" },
        { id: "everything", letter: "C" },
      ],
    },
  ])(
    "offers consecutive focus choices with disabled apps '$disabled'",
    async ({ disabled, choices }) => {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", disabled);
      try {
        const { deps, actor } = focusFixture();
        await promptFocus(deps, actor, "bot");
        expect(posted.flatMap((message) => message.blocks)).toContainEqual(
          expect.objectContaining({
            kind: "choice",
            options: choices.map((choice) => expect.objectContaining(choice)),
          }),
        );
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("still answers an older card that offered inbox", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", "mail");
    try {
      const { deps, actor } = fixture([]);
      expect(await chooseFocus(deps, actor, "bot", "inbox")).toBe(true);
      expect(posted[0]?.blocks).toEqual([
        expect.objectContaining({
          kind: "text",
          text: expect.stringContaining("Email and calendar"),
        }),
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
}
