create table public.nata_library (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.nata_members(id) on delete cascade,
  kind text not null check (kind in ('account','favorite','watch','badge','notice','read')),
  item_key text not null check (length(item_key) between 1 and 320),
  payload jsonb not null default '{}' check (jsonb_typeof(payload)='object' and pg_column_size(payload)<4096),
  seen boolean not null default false,
  created_at timestamptz not null default now(),
  checked_at timestamptz not null default now(),
  unique (member_id,kind,item_key)
);
alter table public.nata_library enable row level security;
revoke all on public.nata_library from public, anon, authenticated;
grant select,insert,update,delete on public.nata_library to service_role;
create index nata_watch_due on public.nata_library(checked_at) where kind='watch';

create function public.nata_library_guard() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
declare
  n integer;
begin
  if tg_op='INSERT' then
    perform pg_advisory_xact_lock(hashtext(new.member_id::text),hashtext(new.kind));
    if new.kind='badge' then
      if new.item_key not in ('1','5','20') or
        (select count(*) from public.nata_orders where member_id=new.member_id
          and payment_status='paid' and fulfillment_status='succeeded'
          and wallet_refund_state is null) < new.item_key::integer then
        raise exception 'MISSION_LOCKED';
      end if;
    end if;
    if new.kind in ('notice','read') then
      delete from public.nata_library where id in (
        select id from public.nata_library where member_id=new.member_id and kind=new.kind
        order by created_at desc,id offset 99);
    else
      select count(*) into n from public.nata_library where member_id=new.member_id and kind=new.kind;
      if n>=30 then raise exception 'LIBRARY_FULL'; end if;
    end if;
  elsif old.kind='watch' and new.payload is distinct from old.payload then
    if new.payload->>'ready'='true' and
      (old.payload->>'ready'='false' or (new.payload->>'price')::bigint < (old.payload->>'price')::bigint) then
      insert into public.nata_library(member_id,kind,item_key,payload)
      values (new.member_id,'notice',gen_random_uuid()::text,new.payload ||
        jsonb_build_object('previous',old.payload->'price','restocked',old.payload->'ready'='false'));
    end if;
  end if;
  return new;
end $$;
revoke all on function public.nata_library_guard() from public,anon,authenticated;
create trigger nata_library_guard before insert or update on public.nata_library
for each row execute function public.nata_library_guard();
