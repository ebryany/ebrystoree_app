import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(resolve(process.argv[2] ?? ".", "package.json"));
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const member = "11111111-1111-4111-8111-111111111111";
const other = "11111111-1111-4111-8111-111111111112";
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create table nata_members(id uuid primary key);
create table nata_orders(member_id uuid,payment_status text,fulfillment_status text,wallet_refund_state text);
insert into nata_members values ('${member}'),('${other}');
insert into nata_orders values ('${member}','paid','failed',null),('${member}','paid','succeeded','credited'),
('${member}','waiting_payment','succeeded',null),('${other}','paid','succeeded',null);
grant select on nata_orders to service_role;`);
await db.exec(readFileSync("supabase/migrations/20261228120000_nata_library.sql", "utf8"));
for (const role of ["anon", "authenticated"]) {
  await db.exec(`set role ${role}`);
  await assert.rejects(db.query("select * from nata_library"), /permission denied/);
  await db.exec("reset role");
}
const add = (kind, key, payload = {}) =>
  db.query("insert into nata_library(member_id,kind,item_key,payload) values($1,$2,$3,$4)", [
    member,
    kind,
    key,
    JSON.stringify(payload),
  ]);
await db.exec("set role service_role");
await assert.rejects(add("badge", "1"), /MISSION_LOCKED/);
await db.exec(
  `reset role;insert into nata_orders values ('${member}','paid','succeeded',null);set role service_role`,
);
await add("badge", "1");
await assert.rejects(add("badge", "1"), /duplicate key/);
await assert.rejects(add("badge", "5"), /MISSION_LOCKED/);
await add("watch", "test", { price: 5000, ready: true });
const update = (price, ready) =>
  db.query("update nata_library set payload=$1 where kind='watch'", [
    JSON.stringify({ price, ready }),
  ]);
await update(6000, true);
await update(4500, true);
await update(4500, true);
await update(4000, false);
await update(4000, true);
const { rows } = await db.query(
  "select member_id,payload,seen from nata_library where kind='notice' order by (payload->>'price')::int desc",
);
assert.equal(rows.length, 2);
assert.equal(rows[0].payload.previous, 6000);
assert.equal(rows[1].payload.restocked, true);
assert.ok(rows.every((r) => r.member_id === member && !r.seen));
for (let i = 0; i < 30; i++) await add("account", String(i));
await assert.rejects(add("account", "overflow"), /LIBRARY_FULL/);
console.log(
  "PASS: RLS, mission ownership, eligibility, duplicate claim, price, restock, account limit",
);
await db.close();
