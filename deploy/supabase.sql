-- Run once in the SQL Editor of the teacher's Supabase project.
-- Only the Render server's service_role may read or write this data.
create table if not exists public.cbi_cloud_data (
  key text primary key,
  revision bigint not null default 1,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.cbi_cloud_lease (
  singleton boolean primary key default true check (singleton),
  owner uuid,
  expires_at timestamptz not null default 'epoch'
);
insert into public.cbi_cloud_lease(singleton) values(true) on conflict do nothing;
alter table public.cbi_cloud_data enable row level security;
alter table public.cbi_cloud_lease enable row level security;
revoke all on public.cbi_cloud_data, public.cbi_cloud_lease from public, anon, authenticated;
grant all on public.cbi_cloud_data, public.cbi_cloud_lease to service_role;

create or replace function public.cbi_take_lease(p_owner uuid)
returns boolean language sql security definer set search_path = public as $$
  with acquired as (
    update cbi_cloud_lease set owner = p_owner,
      expires_at = clock_timestamp() + interval '15 minutes'
    where singleton and (expires_at < clock_timestamp() or owner = p_owner)
    returning 1
  ) select exists(select 1 from acquired);
$$;

create or replace function public.cbi_release_lease(p_owner uuid)
returns void language sql security definer set search_path = public as $$
  update cbi_cloud_lease set owner = null, expires_at = 'epoch'
  where singleton and owner = p_owner;
$$;

create or replace function public.cbi_write_state(
  p_owner uuid, p_key text, p_expected bigint, p_value jsonb
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  current_revision bigint;
  next_revision bigint;
begin
  perform 1 from cbi_cloud_lease
    where singleton and owner = p_owner and expires_at > clock_timestamp()
    for update;
  if not found then raise exception 'LEASE_LOST'; end if;
  select revision into current_revision from cbi_cloud_data where key = p_key for update;
  current_revision := coalesce(current_revision, 0);
  if current_revision <> p_expected then raise exception 'REVISION_CONFLICT'; end if;
  next_revision := current_revision + 1;
  insert into cbi_cloud_data(key, revision, value)
    values(p_key, next_revision, p_value)
    on conflict(key) do update set revision = excluded.revision,
      value = excluded.value, updated_at = now();
  return next_revision;
end;
$$;

revoke all on function public.cbi_take_lease(uuid) from public, anon, authenticated;
revoke all on function public.cbi_release_lease(uuid) from public, anon, authenticated;
revoke all on function public.cbi_write_state(uuid,text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.cbi_take_lease(uuid) to service_role;
grant execute on function public.cbi_release_lease(uuid) to service_role;
grant execute on function public.cbi_write_state(uuid,text,bigint,jsonb) to service_role;

-- The bucket must stay private. No browser/anon read policies are added.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('cbi-private', 'cbi-private', false, 41943040, array['application/octet-stream'])
on conflict(id) do nothing;
