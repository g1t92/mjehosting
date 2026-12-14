-- Manual tests only. No destination numbers, message bodies or raw URLs.
create table public.mje_sunday_sms_tests (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.mje_participants(id) on delete cascade,
  shabbat date not null references public.mje_weeks(shabbat),
  link_digest text not null unique,
  attempted_at timestamptz not null default now(),
  status text not null default 'sending' check(status in ('sending','accepted','failed','unknown')),
  provider_id text
);
alter table public.mje_sunday_sms_tests enable row level security;
revoke all on public.mje_sunday_sms_tests from public,anon,authenticated,service_role;
grant select,insert,update on public.mje_sunday_sms_tests to service_role;

-- Preview reads are side-effect free. Only the verified function can claim
-- one attempt per link. A timed-out send stays locked for review.
create function public.mje_sunday_sms(
  staff_id uuid, pid uuid, wk date, digest_hex text, claim boolean,
  expected_name text default null, expected_role text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  p public.mje_participants;
  deadline timestamptz := ((wk - 4) + time '21:00') at time zone 'America/New_York';
  event uuid;
  previous text;
begin
  if not exists (select 1 from public.mje_staff where user_id=staff_id)
    then return jsonb_build_object('error','staff'); end if;
  if claim then perform pg_advisory_xact_lock(726481); end if;
  select * into p from public.mje_participants where id=pid and status='approved'
    and email_consent and sms_consent and (role='host' or share_consent);
  if not found then return jsonb_build_object('error','ineligible'); end if;
  if deadline<=clock_timestamp() or not exists(select 1 from public.mje_weeks where shabbat=wk)
    then return jsonb_build_object('error','closed'); end if;
  if digest_hex is not null and not exists (
    select 1 from public.mje_invites where participant_id=pid and shabbat=wk
      and token_hash=digest_hex and revoked_at is null and expires_at>clock_timestamp()
  ) then return jsonb_build_object('error','link'); end if;
  if claim then
    if digest_hex is null or expected_name is distinct from p.first_name or expected_role is distinct from p.role
      then return jsonb_build_object('error','changed'); end if;
    insert into public.mje_sunday_sms_tests(participant_id,shabbat,link_digest)
      values(pid,wk,digest_hex) on conflict(link_digest) do nothing returning id into event;
    if event is null then return jsonb_build_object('error','attempted'); end if;
    return jsonb_build_object('id',event);
  end if;
  select status into previous from public.mje_sunday_sms_tests where link_digest=digest_hex;
  return jsonb_build_object('role',p.role,'firstName',p.first_name,'previous',previous);
end;
$$;
revoke all on function public.mje_sunday_sms(uuid,uuid,date,text,boolean,text,text) from public,anon,authenticated;
grant execute on function public.mje_sunday_sms(uuid,uuid,date,text,boolean,text,text) to service_role;
