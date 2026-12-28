// Run with PGlite installed in a temporary directory. No external database or network.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(resolve(process.argv[2] ?? ".", "package.json"));
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table nata_members(id uuid primary key,whatsapp text,is_active boolean default true,balance_idr bigint default 100,updated_at timestamptz);
create table nata_orders(id uuid primary key, invoice_number text, member_id uuid, guest_whatsapp text,
  fulfillment_status text default 'dispatching', payment_status text default 'paid', payment_provider text default 'nata_shopeepay_qris',
  paid_at timestamptz default now(), payment_mutation_id text, digiflazz_ref_id text, provider_status text,
  provider_rc text, provider_sn text, completed_at timestamptz, payable_amount_idr bigint default 5012, updated_at timestamptz, profit_idr bigint);
create table nata_qris_reservations(order_id uuid,mutation_id text,status text,payable_amount bigint);
create table nata_refunds(id uuid primary key default gen_random_uuid(),order_id uuid references nata_orders,
  invoice_number text,amount_idr bigint,method text,reason text,status text,resolved_at timestamptz);
create table nata_member_wallet_ledger(member_id uuid,entry_type text,amount_idr bigint,balance_before_idr bigint,
  balance_after_idr bigint,idempotency_key text unique,order_id uuid references nata_orders,note text);
insert into nata_members(id,whatsapp) values (gen_random_uuid(),'081111111111'),(gen_random_uuid(),'082222222222');
insert into nata_orders(id,invoice_number,guest_whatsapp,payment_mutation_id,digiflazz_ref_id,member_id)
  select gen_random_uuid(),'NATA-10',whatsapp,'pay10','dfz10',id from nata_members where whatsapp='081111111111';
`);
await db.exec(readFileSync(new URL("../supabase/migrations/20261228090000_nata_qris_wallet_refunds.sql",import.meta.url),"utf8"));
await db.exec(`
insert into nata_orders(id,invoice_number,guest_whatsapp,payment_mutation_id,digiflazz_ref_id,member_id)
  select gen_random_uuid(),'NATA-'||i,whatsapp,'pay'||i,'dfz'||i,case when i=2 then null else id end
  from nata_members cross join generate_series(1,9) i where whatsapp='081111111111';
insert into nata_qris_reservations select id,payment_mutation_id,'settled',payable_amount_idr from nata_orders;
`);
const scalar = async sql => Object.values((await db.query(sql)).rows[0])[0];
const balance = () => scalar("select sum(balance_idr)::int from nata_members");
const state = n => scalar(`select wallet_refund_state from nata_orders where invoice_number='NATA-${n}'`);
const otp = (action, code="a", phone="081111111111") => scalar(`select nata_guest_refund_otp(o.id,m.id,'${action}',repeat('${code}',64))
  from nata_orders o, nata_members m where o.invoice_number='NATA-2' and m.whatsapp='${phone}'`);
await db.exec(`
update nata_orders set payment_status='waiting_payment' where invoice_number='NATA-3';
update nata_qris_reservations set payable_amount=5000 where mutation_id='pay4';
update nata_orders set payment_provider='nata_member_balance' where invoice_number='NATA-5';
insert into nata_refunds(order_id,amount_idr,status) select id,10,'requested' from nata_orders where invoice_number='NATA-6';
update nata_orders set provider_sn='delivered' where invoice_number='NATA-7';
update nata_orders set fulfillment_status=case when invoice_number='NATA-9' then 'review' else 'failed' end,
  provider_status='Gagal',provider_rc=case when invoice_number='NATA-8' then '63' else '54' end;
`);
assert.equal(await balance(),5212);
assert.equal(await state(1),"credited");
assert.equal(await state(2),"claimable");
for(let i=3;i<=10;i++) assert.equal(await state(i),null);
await assert.rejects(db.exec("update nata_orders set fulfillment_status='queued' where invoice_number='NATA-1'"),/REFUND_FINAL/);
await assert.rejects(db.exec("update nata_orders set fulfillment_status='queued' where invoice_number='NATA-2'"),/REFUND_RESERVED/);
await assert.rejects(db.exec("insert into nata_refunds(order_id,amount_idr,status) select id,1,'requested' from nata_orders where invoice_number='NATA-1'"),/REFUND_NOT_ALLOWED/);
assert.equal(await otp("send","a","082222222222"),"unavailable");
assert.equal(await otp("send"),"send");
assert.equal(await otp("send"),"cooldown");
await assert.rejects(db.exec("update nata_orders set wallet_refund_state='credited',member_id=(select id from nata_members limit 1) where invoice_number='NATA-2'"),/INVALID_REFUND_CLAIM/);
for(let i=0;i<5;i++) assert.equal(await otp("verify","b"),"invalid");
assert.equal(await otp("verify"),"expired");
await db.exec("update nata_refund_codes set sent_at=now()-interval '6 minutes'");
assert.equal(await otp("send"),"send");
await db.exec("update nata_refund_codes set sent_at=now()-interval '6 minutes'");
assert.equal(await otp("verify"),"expired");
assert.equal(await otp("send","c"),"send");
assert.equal(await otp("verify","a"),"invalid");
assert.equal(await balance(),5212);
assert.equal(await otp("verify","c"),"credited");
assert.equal(await otp("verify","c"),"unavailable");
assert.equal(await balance(),10224);
assert.equal(await scalar("select count(*)::int from nata_member_wallet_ledger"),2);
assert.equal(await scalar("select count(*)::int from nata_refunds where status='completed'"),2);
assert.equal(await scalar("select count(*)::int from nata_refund_codes"),0);
assert.equal(await scalar("select nata_recheck_failed_qris(id) from nata_orders where invoice_number='NATA-10'"),"credited");
assert.equal(await scalar("select nata_recheck_failed_qris(id) from nata_orders where invoice_number='NATA-10'"),"unavailable");
assert.equal(await balance(),15236);
await db.close();
console.log("Nata QRIS refund SQL: member, guest, OTP limits, settlement, manual refund and replay checks passed.");
