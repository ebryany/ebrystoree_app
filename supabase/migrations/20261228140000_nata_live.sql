create function public.nata_queue_snapshot() returns jsonb
language sql stable set search_path=pg_catalog,public as $$
  select jsonb_build_object(
    'waitingRows',coalesce((select jsonb_agg(q) from (
      select id,qr_reservation_id,payable_amount_idr,created_at,expired_at from nata_orders
      where payment_status='waiting_payment' and created_at>=now()-interval '4 hours'
      order by updated_at,id limit 6) q),'[]'),
    'pendingFulfillRows',coalesce((select jsonb_agg(q) from (
      select id,fulfillment_status from nata_orders where payment_status='paid'
      and fulfillment_status in ('queued','pending') and created_at>=now()-interval '4 hours'
      order by updated_at,id limit 8) q),'[]'),
    'stuckDispatchRows',coalesce((select jsonb_agg(q) from (
      select id,digiflazz_ref_id from nata_orders where payment_status='paid'
      and fulfillment_status='dispatching' and updated_at<now()-interval '2 minutes'
      order by updated_at,id limit 5) q),'[]'),
    'pendingTopupRows',coalesce((select jsonb_agg(q) from (
      select id,payable_amount_idr,created_at,expires_at from nata_member_topups
      where status='pending' and created_at>=now()-interval '4 hours'
      order by updated_at,id limit 6) q),'[]'),
    'lateExpiredRows',coalesce((select jsonb_agg(q) from (
      select id,qr_reservation_id,payable_amount_idr,created_at,expired_at from nata_orders
      where payment_status='expired' and qr_reservation_id is not null and payment_mutation_id is null
      and expired_at>=now()-interval '20 minutes' order by updated_at,id limit 3) q),'[]')
  )
$$;

create function public.nata_live_metrics(hours integer, provider text) returns jsonb
language sql stable set search_path=pg_catalog,public as $$
  with filtered as (
    select *,payment_status='paid' as paid,
      payment_status='paid' and fulfillment_status='succeeded' and wallet_refund_state is null as delivered
    from nata_orders where hours in (1,24,168) and created_at>=now()-hours*interval '1 hour'
      and (provider='all' or payment_provider=provider)
  ), summary as (
    select game_slug as slug,max(game_name) as name,count(*) as total,
      count(*) filter(where paid) as paid_count,count(*) filter(where delivered) as success,
      count(*) filter(where payment_status='waiting_payment') as waiting,
      count(*) filter(where paid and fulfillment_status in ('pending','queued','dispatching')) as processing,
      count(*) filter(where paid and fulfillment_status in ('failed','review') and wallet_refund_state is null) as attention,
      count(*) filter(where wallet_refund_state='credited') as refunded,
      coalesce(sum(payable_amount_idr) filter(where delivered),0) as revenue,
      coalesce(sum(profit_idr) filter(where delivered),0) as profit,
      count(*) filter(where delivered and profit_idr is null) as missing,
      round(avg(extract(epoch from completed_at-paid_at)) filter(where delivered and completed_at>=paid_at),1) as seconds
    from filtered group by grouping sets ((game_slug),())
  )
  select jsonb_build_object('groups',(select jsonb_agg(summary order by total desc) from summary),
    'latest',coalesce((select jsonb_agg(q order by created_at desc) from (
      select invoice_number,game_slug,product_name,payment_status,fulfillment_status,wallet_refund_state,created_at,
        row_number() over(partition by game_slug order by created_at desc) as rank
      from filtered) q where rank<=8),'[]'))
$$;

create function public.nata_live_signal() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare
  account uuid;
  invoice text;
begin
  if tg_table_name='nata_orders' then
    if tg_op='UPDATE' and
      (old.payment_status,old.fulfillment_status,old.wallet_refund_state,old.profit_idr,old.completed_at,old.member_id)
      is not distinct from
      (new.payment_status,new.fulfillment_status,new.wallet_refund_state,new.profit_idr,new.completed_at,new.member_id)
      then return new; end if;
    invoice:=new.invoice_number;
    account:=new.member_id;
  elsif tg_table_name='nata_members' then
    account:=new.id;
  else
    account:=new.member_id;
  end if;
  perform realtime.send(jsonb_build_object('member',account,'invoice',invoice),'refresh','nata:internal:v1',true);
  return new;
exception when others then
  raise warning 'Nata Realtime unavailable: %',sqlstate;
  return new;
end $$;
revoke all on function public.nata_live_signal(),public.nata_queue_snapshot(),public.nata_live_metrics(integer,text) from public,anon,authenticated;
grant execute on function public.nata_queue_snapshot(),public.nata_live_metrics(integer,text) to service_role;
create trigger nata_order_signal after insert or update on public.nata_orders
for each row execute function public.nata_live_signal();
create trigger nata_account_signal after update on public.nata_members
for each row when (old.balance_idr is distinct from new.balance_idr or old.points is distinct from new.points)
execute function public.nata_live_signal();
create trigger nata_notice_signal after insert on public.nata_library
for each row when (new.kind='notice') execute function public.nata_live_signal();
