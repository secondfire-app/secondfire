import assert from "node:assert/strict";
import { applied, judge, readShape } from "../update-lib-database.mjs";
import { pendingDrops, protectDrops } from "../update-lib-drops.mjs";

// Reproduce the 0.47.1 schema with both March 25 migrations still waiting.
export function checkPendingDrops({ container, folders, install, apply, query }) {
  const known = [...folders.keys()]
    .filter(
      (name) => name < "20270328" || name === "20270328000000_secondfire_function_permissions",
    )
    .sort();
  const done = known.filter((name) => !name.startsWith("20270325000000_"));
  assert.equal(known.length, 588);
  assert.equal(done.length, 586);
  query("CREATE DATABASE pending OWNER migrator", "postgres", "postgres");
  query(install(done), "pending");
  const database = { postgres: container, owner: "postgres", name: "pending" };
  const write = (sql) => query(sql, "pending", "postgres");
  const previous = { phase: "open", needs: readShape(database) };
  const drops = pendingDrops(known, applied(database));
  assert.deepEqual(pendingDrops(done, applied(database)), []);
  assert.equal(drops.length, 2);
  for (const drop of drops) {
    assert.throws(() => protectDrops(database, [drop], previous), /ritorno precedente/);
    assert.throws(
      () => protectDrops(database, [drop], { phase: "returned", earlier: previous }),
      /ritorno precedente/,
    );
  }
  protectDrops(database, drops);
  write(`
    INSERT INTO organization(id,name,slug,"createdAt") VALUES ('demo','Demo','demo',now());
    INSERT INTO "user"(id,name,email,"updatedAt") VALUES ('u','U','u@example.invalid',now());
    INSERT INTO member(id,"organizationId","userId",role,"createdAt") VALUES ('m','demo','u','member',now());
    INSERT INTO spaces(id,"organizationId",name,"isDefault") VALUES ('s','demo','Demo',true);
    INSERT INTO bots(id,"userId","spaceId",name,color,"updatedAt") VALUES ('b','u','s','Demo','blue',now());
    INSERT INTO vault_credentials(id,"userId",name,origin,auth,ciphertext,"updatedAt") VALUES ('v','u','Demo','https://example.invalid','{}','fake',now());
    INSERT INTO pilot_logins(id,space_id,user_id,bot_id,credential_id,saved_at,site,activation,grant_id) VALUES ('initial','s','u','b','v',now(),'example.invalid','test','g');`);
  // Writes between the successful trial and the site closing.
  write("UPDATE pilot_logins SET proof = ''");
  assert.throws(() => protectDrops(database, drops), /Pilot/);
  write("UPDATE pilot_logins SET proof = NULL");
  write(
    `INSERT INTO computer_allowance_grants(id,"organizationId","amountCents") VALUES ('demo','demo',123)`,
  );
  assert.throws(() => protectDrops(database, drops), /concessioni/);
  write(`INSERT INTO billing_audit_events(source,kind,"organizationId",details)
    VALUES ('computer-allowance:demo','computer_allowance_granted','demo','{"amountCents":124}')`);
  assert.throws(() => protectDrops(database, drops), /concessioni/);
  assert.deepEqual(applied(database), done);
  assert.deepEqual(judge(database, previous.needs), []);
  write(`UPDATE computer_allowance_grants SET "amountCents"=124 WHERE id='demo'`);
  protectDrops(database, drops);
  query(apply(drops), "pending");
  assert.deepEqual(applied(database), known);
  assert.deepEqual(pendingDrops(known, applied(database)), []);
  assert.equal(judge(database, previous.needs).length, 5);
}
