import assert from "node:assert/strict";
import { Resolver } from "node:dns/promises";
import { connect } from "node:net";

const dns = new Resolver({ timeout: 2_000, tries: 1 });
const database = new URL(process.env.DATABASE_URL);
const model = new URL(process.env.RAKAZO_LOCAL_MODELS_URL);

function tcp(host, port) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setTimeout(2_000, () => socket.destroy(new Error(`TCP timeout: ${host}:${port}`)));
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.end();
      resolve();
    });
  });
}

assert((await dns.resolve4(database.hostname)).length > 0);
await tcp(database.hostname, Number(database.port || 5432));
assert.equal(model.hostname, "127.0.0.1");
await tcp(model.hostname, Number(model.port));

// example.com resolves publicly. The TCP targets use reserved documentation ranges.
await assert.rejects(dns.resolve4("example.com"), { code: "ESERVFAIL" });
for (const host of ["192.0.2.1", "2001:db8::1"]) {
  await assert.rejects(tcp(host, 443), { code: "ENETUNREACH" });
}
console.log(
  "Internal DNS, PostgreSQL and loopback model reachable; external DNS, IPv4 and IPv6 blocked.",
);
