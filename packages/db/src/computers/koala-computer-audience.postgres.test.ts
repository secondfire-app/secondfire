import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsSystem } from "../database/row-security.js";
import { createKoalaUseFixture } from "../koala-use.test-support.js";
import { ensureComputerRecord } from "./computers.js";
import { assertKoalaComputerAudience, koalaComputerForWork } from "./koala-computer-audience.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Dischi fisici di Anna e Bruno, senza fornitore esterno",
  () => {
    let fx: Awaited<ReturnType<typeof createKoalaUseFixture>>;
    let root: string;
    beforeAll(async () => {
      fx = await createKoalaUseFixture();
      root = await mkdtemp(join(tmpdir(), "koala-dischi-inventati-"));
    }, 120_000);
    afterAll(async () => {
      await fx?.cleanup();
      if (root) await rm(root, { recursive: true, force: true });
    });
    it("assegna dischi diversi allo stesso agente, mantiene il disco di Anna e ricontrolla i destinatari", async () => {
      await runAsSystem(
        "test the persistent home assignment with invented people and isolated filesystem roots",
        async () => {
          const base = await ensureComputerRecord(fx.db, {
            mode: "team",
            spaceId: fx.id("space"),
            userId: fx.id("T"),
            kind: "fake",
          });
          const work = (key: "M" | "N") => ({ ...fx.runs[key], runId: fx.runs[key].id });
          const a = await koalaComputerForWork(fx.db, work("M"), base);
          const b = await koalaComputerForWork(fx.db, work("N"), base);
          expect(a.id).not.toBe(b.id);
          expect(a.homeKey.slice(0, 40)).not.toBe(b.homeKey.slice(0, 40));
          for (const row of [a, b]) await mkdir(join(root, row.homeKey));
          await writeFile(join(root, a.homeKey, "preventivo.txt"), "Documento inventato");
          const command = promisify(execFile);
          // Local fixture for a shell and a program starting in the assigned provider home.
          for (const [executable, args] of [
            ["/bin/sh", ["-c", "ls -1"]],
            [
              process.execPath,
              ["-e", 'process.stdout.write(require("node:fs").readdirSync(".").join(","))'],
            ],
          ] as const) {
            expect(
              (await command(executable, [...args], { cwd: join(root, a.homeKey) })).stdout.trim(),
            ).toBe("preventivo.txt");
            expect(
              (await command(executable, [...args], { cwd: join(root, b.homeKey) })).stdout.trim(),
            ).toBe("");
          }
          expect(await readdir(join(root, b.homeKey))).toEqual([]);
          expect(
            await readFile(
              join(
                root,
                (await koalaComputerForWork(fx.db, work("M"), base)).homeKey,
                "preventivo.txt",
              ),
              "utf8",
            ),
          ).toBe("Documento inventato");
          await fx.share("N");
          try {
            await expect(assertKoalaComputerAudience(fx.db, work("M"), a)).rejects.toThrow(
              "destinatari",
            );
            const shared = await koalaComputerForWork(fx.db, work("M"), base);
            expect(shared.homeKey).not.toBe(a.homeKey);
          } finally {
            await fx.revoke("N");
          }
        },
      );
    });
  },
);
