import type { AdapterContext, AgentHomeStore } from "@secondfire/adapter-kit";
import { expect, it } from "vitest";
import { resolveSavedComputerHomePath } from "./secondfire-workspace-home.js";

const context = {} as AdapterContext;

function resolve(files: Record<string, string>, value: string) {
  const home = {
    readFile: async (_key: string, file: string) => {
      const content = files[file];
      if (content === undefined) throw new Error("missing");
      return content;
    },
  } as unknown as AgentHomeStore;
  return resolveSavedComputerHomePath(home, "bot", value, context);
}

it.each([
  [".config/secondfire-desktop-home-names", "agente\nprimo\n"],
  [".config/koala-desktop-home-names", "agente\nprimo\n"],
  [".config/secondfire-desktop-home", "/home/primo"],
  [".config/koala-desktop-home", "/home/primo"],
])("resolves a former home path saved in %s", async (file, content) => {
  await expect(resolve({ [file]: content }, "/home/primo/report.pdf")).resolves.toBe(
    "/home/rakazo/report.pdf",
  );
  await expect(resolve({ [file]: content }, "/home/other/report.pdf")).resolves.toBe(
    "/home/other/report.pdf",
  );
});
