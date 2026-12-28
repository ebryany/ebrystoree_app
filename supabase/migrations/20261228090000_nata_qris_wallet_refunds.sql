begin;
set local lock_timeout = '5s';

-- NULL leaves historical orders untouched. Only a new definitive supplier failure
-- opens a claim; viewing an old invoice must never move money.
alter table public.nata_orders add column wallet_refund_state text
  check (wallet_refund_state in ('claimable','credited'));
alter table public.nata_orders add column qris_auto_refund boolean not null default false;
alter table public.nata_orders alter column qris_auto_refund set default true;

create table public.nata_refund_codes (
  order_id uuid primary key references public.nata_orders(id) on delete cascade,
  member_id uuid not null references public.nata_members(id) on delete cascade,
  code_digest text not null check (length(code_digest) = 64),
  sent_at timestamptz not null default now(),
  verified boolean not null default false,
  attempts integer not null default 0 check (attempts between 0 and 5)
);
alter table public.nata_refund_codes enable row level security;
revoke all on public.nata_refund_codes from public, anon, authenticated, service_role;

-- Manual and automatic refunds serialize on the same order. A completed
-- wallet entry cannot be reopened by editing its admin record.
create function public.nata_guard_refund_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.nata_orders%rowtype;
  v_reserved bigint;
begin
  if tg_op = 'UPDATE' and (old.order_id <> new.order_id or old.status = 'completed') then
    raise exception 'REFUND_FINAL';
  end if;
  select * into strict v_order from public.nata_orders where id = new.order_id for update;
  if new.status = 'rejected' then return new; end if;
  if v_order.payment_status <> 'paid' or v_order.fulfillment_status = 'refunded'
    or exists (select 1 from public.nata_member_wallet_ledger
               where order_id = new.order_id and entry_type = 'order_refund') then
    raise exception 'REFUND_NOT_ALLOWED';
  end if;
  select coalesce(sum(amount_idr),0) into v_reserved from public.nata_refunds
    where order_id = new.order_id and id <> new.id and status <> 'rejected';
  if v_reserved + new.amount_idr > v_order.payable_amount_idr then
    raise exception 'EXCEEDS_PAID_AMOUNT';
  end if;
  return new;
end;
$$;
revoke all on function public.nata_guard_refund_record() from public, anon, authenticated;
create trigger nata_guard_refund_record before insert or update on public.nata_refunds
  for each row execute function public.nata_guard_refund_record();

create function public.nata_apply_qris_refund() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_member public.nata_members%rowtype;
  v_claim boolean := old.wallet_refund_state is not distinct from 'claimable';
  v_recheck boolean := old.fulfillment_status = 'failed' and new.wallet_refund_state is not distinct from 'activate';
begin
  if old.fulfillment_status = 'refunded' and new.fulfillment_status <> 'refunded' then
    raise exception 'REFUND_FINAL';
  end if;
  if old.wallet_refund_state = 'credited' then
    if new.wallet_refund_state is distinct from 'credited' or new.member_id is distinct from old.member_id then
      raise exception 'REFUND_FINAL';
    end if;
    return new;
  end if;
  if v_claim then
    if new.fulfillment_status = 'refunded' then
      new.wallet_refund_state := null;
      delete from public.nata_refund_codes where order_id = old.id;
      return new;
    end if;
    if new.fulfillment_status <> 'failed' then raise exception 'REFUND_RESERVED'; end if;
    if new.member_id is null and new.wallet_refund_state = 'claimable' then return new; end if;
    if new.wallet_refund_state is distinct from 'credited' or old.member_id is not null
      or new.member_id is null or not exists (
        select 1 from public.nata_refund_codes where order_id = old.id
          and member_id = new.member_id and verified and attempts < 5 and sent_at > now() - interval '5 minutes'
      ) then raise exception 'INVALID_REFUND_CLAIM'; end if;
  elsif v_recheck and new.fulfillment_status = 'failed' then
    new.wallet_refund_state := null;
  elsif new.wallet_refund_state is not null then
    raise exception 'INVALID_REFUND_STATE';
  elsif not old.qris_auto_refund or new.fulfillment_status <> 'failed'
     or old.fulfillment_status not in ('dispatching','pending','review')
     or old.payment_provider <> 'nata_shopeepay_qris' then
    return new;
  end if;
  if old.payment_status is distinct from 'paid' or new.payment_status is distinct from 'paid'
    or new.payment_provider is distinct from 'nata_shopeepay_qris'
    or old.paid_at is null or old.payable_amount_idr <= 0
    or new.payable_amount_idr is distinct from old.payable_amount_idr
    or new.guest_whatsapp is distinct from old.guest_whatsapp
    or (not v_claim and new.member_id is distinct from old.member_id)
    or nullif(btrim(old.digiflazz_ref_id),'') is null
    or lower(btrim(coalesce(new.provider_status,''))) <> 'gagal'
    or btrim(coalesce(new.provider_rc,'')) not in ('02','43','51','54','55','60')
    or nullif(btrim(new.provider_sn),'') is not null or new.completed_at is not null
    or not exists (
      select 1 from public.nata_qris_reservations r where r.order_id = old.id
        and r.status = 'settled' and r.mutation_id = nullif(old.payment_mutation_id,'')
        and r.payable_amount = old.payable_amount_idr
    ) or exists (
      select 1 from public.nata_refunds where order_id = old.id and status <> 'rejected'
    ) or exists (
      select 1 from public.nata_member_wallet_ledger where (order_id = old.id and entry_type = 'order_refund')
        or idempotency_key = 'nata_ord_ref_' || old.id
    ) then
    if v_claim then raise exception 'REFUND_NOT_ELIGIBLE'; end if;
    return new;
  end if;
  if new.member_id is null then
    new.wallet_refund_state := 'claimable';
    return new;
  end if;
  select * into v_member from public.nata_members where id = new.member_id for update;
  if not found or (v_claim and (v_member.is_active is not true or v_member.whatsapp is distinct from old.guest_whatsapp)) then
    raise exception 'INVALID_REFUND_MEMBER';
  end if;
  insert into public.nata_refunds(order_id, invoice_number, amount_idr, method, reason, status, resolved_at)
    values(old.id, old.invoice_number, old.payable_amount_idr, 'saldo_member',
           'Refund QRIS ke saldo: pengiriman gagal', 'completed', now());
  insert into public.nata_member_wallet_ledger
    (member_id,entry_type,amount_idr,balance_before_idr,balance_after_idr,idempotency_key,order_id,note)
    values(v_member.id,'order_refund',old.payable_amount_idr,v_member.balance_idr,
      v_member.balance_idr + old.payable_amount_idr,'order_refund:' || old.id,old.id,
      'Refund QRIS ' || old.invoice_number);
  update public.nata_members set balance_idr = balance_idr + old.payable_amount_idr, updated_at = now()
    where id = v_member.id;
  new.wallet_refund_state := 'credited';
  new.fulfillment_status := 'refunded';
  new.profit_idr := 0;
  return new;
end;
$$;
revoke all on function public.nata_apply_qris_refund() from public, anon, authenticated;
create trigger nata_apply_qris_refund before update on public.nata_orders
  for each row execute function public.nata_apply_qris_refund();

create function public.nata_guest_refund_otp(
  p_order uuid, p_member uuid, p_action text, p_digest text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_order public.nata_orders%rowtype;
  v_code public.nata_refund_codes%rowtype;
begin
  select * into v_order from public.nata_orders where id = p_order for update;
  if not found or v_order.wallet_refund_state is distinct from 'claimable'
    or v_order.fulfillment_status <> 'failed' or v_order.payment_status <> 'paid'
    or v_order.member_id is not null or p_digest is null or length(p_digest) <> 64
    or not exists (select 1 from public.nata_members where id=p_member and is_active
                    and whatsapp=v_order.guest_whatsapp)
    or exists (select 1 from public.nata_refunds where order_id=p_order and status <> 'rejected')
    then return 'unavailable'; end if;
  select * into v_code from public.nata_refund_codes where order_id=p_order for update;
  if p_action = 'send' then
    if v_code.sent_at > now() - interval '60 seconds' then return 'cooldown'; end if;
    insert into public.nata_refund_codes(order_id,member_id,code_digest)
      values(p_order,p_member,p_digest)
      on conflict (order_id) do update set member_id=p_member,code_digest=p_digest,sent_at=now(),attempts=0;
    return 'send';
  end if;
  if p_action is distinct from 'verify' or v_code.member_id is distinct from p_member
    or v_code.sent_at <= now() - interval '5 minutes' or v_code.attempts >= 5 then return 'expired'; end if;
  if v_code.code_digest is distinct from p_digest then
    update public.nata_refund_codes set attempts=attempts+1 where order_id=p_order;
    return 'invalid';
  end if;
  update public.nata_refund_codes set verified=true where order_id=p_order;
  update public.nata_orders set member_id=p_member, wallet_refund_state='credited', updated_at=now()
    where id=p_order;
  delete from public.nata_refund_codes where order_id=p_order;
  return 'credited';
end;
$$;
revoke all on function public.nata_guest_refund_otp(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.nata_guest_refund_otp(uuid,uuid,text,text) to service_role;

-- Explicit per-invoice recovery only, never a bulk credit during migration.
create function public.nata_recheck_failed_qris(p_order uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
begin
  update public.nata_orders set wallet_refund_state='activate',updated_at=now()
    where id=p_order and payment_provider='nata_shopeepay_qris' and payment_status='paid'
      and fulfillment_status='failed' and wallet_refund_state is null
    returning wallet_refund_state into v_state;
  return coalesce(v_state,'unavailable');
end;
$$;
revoke all on function public.nata_recheck_failed_qris(uuid) from public, anon, authenticated;
grant execute on function public.nata_recheck_failed_qris(uuid) to service_role;
commit;
