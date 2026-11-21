import { describe, expect, it } from "vitest";
import { koalaTeamFaces } from "./koala-team-faces";

const bot = (id: string, color: string) => ({ id, name: `Agente ${id}`, color });
const bots = [bot("a", "#111111"), bot("b", "#222222"), bot("c", "#333333"), bot("d", "#444444")];
const team = (ids: string[], leaderBotId: string) => ({
  leaderBotId,
  members: ids.map((id) => ({ id, name: `Agente ${id}` })),
});

describe("koalaTeamFaces", () => {
  it("puts the leader last, in front, when every koala shows", () => {
    expect(koalaTeamFaces(team(["a", "b"], "a"), bots).map((face) => face.botId)).toEqual([
      "b",
      "a",
    ]);
    expect(koalaTeamFaces(team(["a", "b", "c"], "b"), bots).map((face) => face.botId)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("puts the leader second, the front koala beside the count, when more than three", () => {
    const faces = koalaTeamFaces(team(["a", "b", "c", "d"], "d"), bots);
    expect(faces.map((face) => face.botId)).toEqual(["a", "d", "b", "c"]);
  });

  it("uses each agent's own colour and koala, and a fallback colour for an unknown agent", () => {
    const faces = koalaTeamFaces(team(["a", "x"], "a"), [
      { ...bot("a", "#111111"), koalaAppearance: { version: 1 } as never },
    ]);
    expect(faces[1]).toMatchObject({ botId: "a", color: "#111111", name: "Agente a" });
    expect(faces[1]?.koalaAppearance).toEqual({ version: 1 });
    expect(faces[0]).toMatchObject({ botId: "x", name: "Agente x" });
    expect(faces[0]?.color).toMatch(/^#|^var\(|^hsl|^oklch|^rgb/);
  });
});
