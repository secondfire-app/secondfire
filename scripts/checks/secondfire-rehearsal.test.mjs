import assert from "node:assert/strict";
import test from "node:test";
import { space } from "../secondfire/rehearsal/guide.mjs";

test("the rehearsal keeps free space when a live volume scan fails", async () => {
  for (const failures of [1, 3]) {
    let scans = 0;
    let disks = 0;
    const report = await space(
      ([command]) => {
        if (command === "run") {
          disks++;
          return "overlay 2097152 1048576 1048576 50% /";
        }
        if (++scans <= failures) throw new Error("temporary file disappeared");
        return "Images 4GB\nLocal Volumes 2GB";
      },
      () => {},
    );
    assert.deepEqual(report, { free: "1.0 GB", volumes: failures === 1 ? "2GB" : "unavailable" });
    assert.equal(disks, 1);
    assert.equal(scans, Math.min(failures + 1, 3));
  }
});
