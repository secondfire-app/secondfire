import { describe, expect, it } from "vitest";
import { managedHomePrefix, resolveManagedHomePath } from "./koala-workspace-home.js";

describe("managed workspace home aliases", () => {
  it.each(["rakazo", "agente", "provanome"])(
    "maps the %s home and keeps its tail",
    async (name) => {
      const root = `/home/${name}`;
      const run = async (argv: string[]) => {
        expect(argv).toEqual(["test", root, "-ef", "/home/rakazo"]);
        return 0;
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
    await expect(resolveManagedHomePath("/home/other/work", async () => 1)).resolves.toBe(
      "/home/other/work",
    );
  });
});
