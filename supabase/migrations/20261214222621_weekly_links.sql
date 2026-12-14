-- Pilot only. The Edge Function verifies staff identities and hashes invitation
-- secrets. Neither procedure is callable with a browser's role.
create function public.mje_weekly_manage(
  staff_id uuid, action text, wk date, pid uuid default null, digest_hex text default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  deadline timestamptz := ((wk - 4) + time '21:00') at time zone 'America/New_York';
begin
  if not exists (select 1 from public.mje_staff where user_id = staff_id) then
    return jsonb_build_object('error','staff');
  end if;
  if not exists (select 1 from public.mje_weeks where shabbat=wk) then
    return jsonb_build_object('error','week');
  end if;
  if action='list' then
    return jsonb_build_object('deadline', deadline, 'active', coalesce((
      select jsonb_agg(participant_id) from public.mje_invites
      where shabbat=wk and revoked_at is null and expires_at>now() and deadline>now()
    ),'[]'::jsonb));
  end if;
  perform pg_advisory_xact_lock(726481);
  if action='revoke' then
    update public.mje_invites set revoked_at=clock_timestamp()
      where participant_id=pid and shabbat=wk and revoked_at is null;
    return jsonb_build_object('revoked',true);
  end if;
  if action is distinct from 'issue' or digest_hex is null or digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error','invalid');
  end if;
  if deadline<=clock_timestamp() then return jsonb_build_object('error','closed'); end if;
  if not exists(select 1 from public.mje_participants where id=pid and status='approved'
      and email_consent and (role='host' or share_consent)) then
    return jsonb_build_object('error','ineligible');
  end if;
  insert into public.mje_invites (participant_id,shabbat,token_hash,expires_at)
    values(pid,wk,digest_hex,deadline)
    on conflict (participant_id,shabbat) do update
    set token_hash=excluded.token_hash, expires_at=excluded.expires_at, revoked_at=null;
  return jsonb_build_object('deadline',deadline);
end;
$$;

-- A suspended participant's old links must stay invalid after reapproval.
create function mje_private.retire_weekly_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status<>'approved' or not new.email_consent or (new.role='guest' and not new.share_consent) then
    update public.mje_invites set revoked_at=now() where participant_id=new.id and revoked_at is null;
  end if;
  return new;
end;
$$;
revoke all on function mje_private.retire_weekly_links() from public,anon,authenticated;
create trigger mje_retire_weekly_links after update of status,email_consent,share_consent
on public.mje_participants for each row execute function mje_private.retire_weekly_links();

create function public.mje_weekly_reply(
  digest_hex text, answer jsonb default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  inv public.mje_invites;
  person public.mje_participants;
  prior public.mje_responses;
  fri integer;
  sat integer;
  note text;
begin
  if answer is not null then
    -- Ignore invalid secrets before taking the existing matching lock.
    if not exists(select 1 from public.mje_invites where token_hash=digest_hex and revoked_at is null and expires_at>now())
      then return jsonb_build_object('error','unavailable'); end if;
    perform pg_advisory_xact_lock(726481);
  end if;
  select * into inv from public.mje_invites where token_hash=digest_hex
    and revoked_at is null and expires_at>clock_timestamp()
    and ((shabbat - 4) + time '21:00') at time zone 'America/New_York' > clock_timestamp();
  if not found then return jsonb_build_object('error','unavailable'); end if;
  select * into person from public.mje_participants where id=inv.participant_id
    and status='approved' and email_consent and (role='host' or share_consent);
  if not found then return jsonb_build_object('error','unavailable'); end if;
  select * into prior from public.mje_responses where participant_id=person.id and shabbat=inv.shabbat;
  if answer is not null then
    if answer->>'version' is distinct from coalesce(md5(prior.updated_at::text || prior::text),'new')
      then return jsonb_build_object('error','changed'); end if;
    if coalesce(answer->>'friday','') !~ '^[0-9]{1,2}$' or coalesce(answer->>'lunch','') !~ '^[0-9]{1,2}$'
      then return jsonb_build_object('error','invalid'); end if;
    fri := (answer->>'friday')::integer;
    sat := (answer->>'lunch')::integer;
    if person.role='guest' and (fri>0 or sat>0) then
      note := nullif(btrim(answer->>'notes'),'');
    end if;
    if greatest(fri,sat)>(case when person.role='guest' then 1 else 30 end)
       or length(note)>1000 then return jsonb_build_object('error','invalid'); end if;
    if exists(select 1 from public.mje_matches where shabbat=inv.shabbat and status<>'cancelled'
        and (host_id=person.id or guest_id=person.id) group by meal
        having count(*)>case when meal='friday' then fri else sat end)
      then return jsonb_build_object('error','matched'); end if;
    insert into public.mje_responses(participant_id,shabbat,friday_seats,lunch_seats,notes,updated_at)
    values(person.id,inv.shabbat,fri,sat,note,clock_timestamp())
    on conflict (participant_id,shabbat) do update set
      friday_seats=excluded.friday_seats,lunch_seats=excluded.lunch_seats,
      notes=case when person.role='guest' then excluded.notes else public.mje_responses.notes end,updated_at=excluded.updated_at returning * into prior;
  end if;
  return jsonb_build_object('role',person.role,'firstName',person.first_name,'week',inv.shabbat,
    'deadline',inv.expires_at,'friday',prior.friday_seats,'lunch',prior.lunch_seats,
    'notes',case when person.role='guest' then prior.notes end,'version',coalesce(md5(prior.updated_at::text || prior::text),'new'));
end;
$$;
revoke all on function public.mje_weekly_manage(uuid,text,date,uuid,text),
  public.mje_weekly_reply(text,jsonb) from public,anon,authenticated;
grant execute on function public.mje_weekly_manage(uuid,text,date,uuid,text),
  public.mje_weekly_reply(text,jsonb) to service_role;
