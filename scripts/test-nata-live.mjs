import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
const { PGlite } = createRequire(resolve(process.argv[2] ?? ".", "package.json"))(
  "@electric-sql/pglite",
);
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;create role service_role;
create schema realtime;
create table signals(payload jsonb,private boolean);
create function realtime.send(jsonb,text,text,boolean) returns void language sql as 'insert into public.signals values($1,$4)';
create table nata_members(id uuid,balance_idr int,points int);
create table nata_library(member_id uuid,kind text);
create table nata_member_topups(id int,status text,payable_amount_idr int,created_at timestamptz,expires_at timestamptz,updated_at timestamptz);
create table nata_orders(id serial,invoice_number text,member_id uuid,qr_reservation_id uuid,payable_amount_idr int default 12000,profit_idr int default 300,
created_at timestamptz default now(),updated_at timestamptz default now(),expired_at timestamptz default now(),paid_at timestamptz default now()-interval '3s',completed_at timestamptz default now(),payment_status text,fulfillment_status text,wallet_refund_state text,
payment_provider text default 'qris',digiflazz_ref_id text,payment_mutation_id text,game_slug text default 'ml',game_name text,product_name text);`);
await db.exec(readFileSync("supabase/migrations/20261228140000_nata_live.sql", "utf8"));
const first = async (sql) => (await db.query(sql)).rows[0];
await db.exec(`set role anon`);
await assert.rejects(first("select nata_queue_snapshot()"), /permission denied/);
await db.exec(`reset role;
insert into nata_orders(payment_status,fulfillment_status,wallet_refund_state) values ('paid','succeeded',null),('paid','failed','credited'),('paid','review',null),('paid','pending',null);
insert into nata_orders(payment_status) select 'waiting_payment' from generate_series(1,10);
insert into nata_orders(payment_status,qr_reservation_id) values ('expired',gen_random_uuid());
insert into nata_orders(payment_status,fulfillment_status,updated_at) values ('paid','dispatching',now()-interval '3 minutes');
insert into nata_member_topups(status,created_at) values ('pending',now());
update nata_orders set updated_at=now() where payment_status='waiting_payment';
insert into nata_library(kind) values ('notice'),('favorite');
insert into nata_members values(gen_random_uuid(),10,0);
update nata_members set balance_idr=12;`);
assert.equal((await first("select count(*)::int n from signals where private")).n, 18);
const { q } = await first("select nata_queue_snapshot() q");
assert.deepEqual(
  Object.values(q)
    .map((a) => a.length)
    .sort(),
  [1, 1, 1, 1, 6],
);
const { m } = await first("select nata_live_metrics(24,'qris') m");
assert.equal(m.latest.length, 8);
const g = m.groups.find((g) => g.slug === null);
assert.deepEqual(
  [g.revenue, g.profit, g.refunded, g.attention, g.processing, g.seconds, g.success],
  [12000, 300, 1, 1, 2, 3, 1],
);
assert.equal((await first("select nata_live_metrics(1,'balance') m")).m.groups[0].total, 0);
await db.exec(
  "drop function realtime.send(jsonb,text,text,boolean);update nata_members set balance_idr=30;",
);
assert.equal((await first("select balance_idr from nata_members")).balance_idr, 30);
await db.close();
console.log(
  "PASS: queue, ACL, metrics, filters, financial isolation, private events, Realtime outage",
);
