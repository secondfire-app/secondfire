// Asks the public address of the invented install five times a second, and writes in a file each
// time that it did not answer: when it stopped, and for how many seconds. A process of its own,
// so that nothing else the rehearsal does can delay it.
//
//   node watch-site.mjs <file>
import { appendFileSync } from "node:fs";
import { request, wait } from "./client.mjs";
import { DOOR_PORT } from "./previous-install.mjs";

const LONG = 1000;
let last = 0;
for (;;) {
  const asked = Date.now();
  const answer = await request(DOOR_PORT, "GET", "/app", {
    ...{ timeout: 5000, headers: { accept: "text/html" } },
  }).catch(() => undefined);
  if (answer?.status === 200) {
    if (last && asked - last > LONG)
      appendFileSync(process.argv[2], `${last} ${(asked - last) / 1000}\n`);
    last = Date.now();
  }
  await wait(200);
}
