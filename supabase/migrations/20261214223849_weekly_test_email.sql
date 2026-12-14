-- Manual pilot invitations only. No queue, participant addresses or raw links.
create table public.mje_weekly_test_events (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.mje_participants(id) on delete cascade,
  shabbat date not null references public.mje_weeks(shabbat),
  link_digest text not null unique,
  status text not null check (status in ('sending','accepted','failed','unknown')),
  attempted_at timestamptz not null default now(),
  attempts integer not null default 1,
  provider_id text
);
create index mje_weekly_test_history on public.mje_weekly_test_events(participant_id,shabbat);
alter table public.mje_weekly_test_events enable row level security;
revoke all on public.mje_weekly_test_events from public, anon, authenticated, service_role;
grant select (id,participant_id,shabbat,status,attempted_at,attempts)
  on public.mje_weekly_test_events to authenticated;
grant select,insert,update on public.mje_weekly_test_events to service_role;
create policy "Staff can see weekly test history" on public.mje_weekly_test_events
for select to authenticated using (
  exists (select 1 from public.mje_staff where user_id=(select auth.uid()))
);

-- The verified pilot administrator can test an exact existing link or make
-- one only if none is active. Concurrent sends cannot rotate an active link.
create function public.mje_claim_weekly_test(
  staff_id uuid, pid uuid, wk date, digest_hex text, create_link boolean
) returns table(event_id uuid, first_name text, template_id text)
language plpgsql security invoker set search_path='' as $$
declare
  issued jsonb;
begin
  perform pg_advisory_xact_lock(726481);
  if not exists(select 1 from public.mje_staff where user_id=staff_id)
     or ((wk - 4) + time '21:00') at time zone 'America/New_York' <= clock_timestamp()
     then return; end if;
  if create_link then
    if exists(select 1 from public.mje_invites where participant_id=pid and shabbat=wk
      and revoked_at is null and expires_at>clock_timestamp()) then return; end if;
    issued := public.mje_weekly_manage(staff_id,'issue',wk,pid,digest_hex);
    if not (issued ? 'deadline') then return; end if;
  end if;
  return query
  with claimed as (
    insert into public.mje_weekly_test_events as e (participant_id,shabbat,link_digest,status)
      select i.participant_id,i.shabbat,i.token_hash,'sending'
      from public.mje_invites i join public.mje_participants p on p.id=i.participant_id
      where i.participant_id=pid and i.shabbat=wk and i.token_hash=digest_hex
        and i.revoked_at is null and i.expires_at>clock_timestamp()
        and p.status='approved' and p.email_consent and (p.role='host' or p.share_consent)
    on conflict(link_digest) do update set status='sending',
      attempts=e.attempts+1,attempted_at=clock_timestamp()
      where e.status='failed'
    returning e.id,e.participant_id
  )
  select c.id,p.first_name,p.role || '_sunday'
  from claimed c join public.mje_participants p on p.id=c.participant_id;
end;
$$;
revoke all on function public.mje_claim_weekly_test(uuid,uuid,date,text,boolean) from public,anon,authenticated;
grant execute on function public.mje_claim_weekly_test(uuid,uuid,date,text,boolean) to service_role;
