import { describe, expect, it } from "vitest";
import { managedHomePrefix, resolveManagedHomePath } from "./secondfire-workspace-home.js";

describe("managed workspace home aliases", () => {
  it.each([".workspace", "rakazo", "agente", "provanome"])(
    "maps the %s home and keeps its tail",
    async (name) => {
      const root = `/home/${name}`;
      const run = async (prefix: string) => {
        expect(prefix).toEqual(root);
        return true;
      };
      await expect(resolveManagedHomePath(root, run)).resolves.toBe("/home/rakazo");
      await expect(resolveManagedHomePath(`${root}/report.pdf`, run)).resolves.toBe(
        "/home/rakazo/report.pdf",
      );
    },
  );

  it("keeps an unrelated absolute path and a workspace-relative folder", async () => {
    expect(managedHomePrefix("home/agente/work")).toBeUndefined();
    expect(managedHomePrefix("/home/agente.name/work")).toBeUndefined();
    await expect(resolveManagedHomePath("/home/other/work", async () => false)).resolves.toBe(
      "/home/other/work",
    );
  });
});
