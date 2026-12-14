-- Separate from the delivery queue. These events never send mail by themselves.
create table public.mje_pilot_email_events (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.mje_participants(id) on delete cascade,
  kind text not null check (kind in ('registration','approval')),
  status text not null check (status in ('ready','sending','accepted','failed','unknown','skipped')),
  created_at timestamptz not null default now(),
  attempted_at timestamptz,
  attempts integer not null default 0,
  provider_id text,
  unique (participant_id, kind)
);

alter table public.mje_pilot_email_events enable row level security;
revoke all on public.mje_pilot_email_events from public, anon, authenticated;
grant select on public.mje_pilot_email_events to authenticated;
grant select, update on public.mje_pilot_email_events to service_role;
create policy "Staff can read pilot email history" on public.mje_pilot_email_events
  for select to authenticated using (
    exists (select 1 from public.mje_staff where user_id = (select auth.uid()))
  );

-- Only a trigger can create events. Keep the privileged function off the API.
create schema if not exists mje_private;
create function mje_private.record_pilot_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.mje_pilot_email_events (participant_id, kind, status)
      values (new.id, 'registration', case when new.email_consent then 'ready' else 'skipped' end);
    end if;
  else
    update public.mje_pilot_email_events set status = 'skipped'
    where participant_id = new.id and status in ('ready','failed')
      and (not new.email_consent or new.status <> case kind when 'registration' then 'pending' else 'approved' end);
    if new.status = 'approved' and old.status is distinct from new.status then
      insert into public.mje_pilot_email_events (participant_id, kind, status)
      values (new.id, 'approval', case when new.email_consent then 'ready' else 'skipped' end)
      on conflict (participant_id, kind) do nothing;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function mje_private.record_pilot_email() from public, anon, authenticated;
create trigger mje_record_pilot_email after insert or update of status, email_consent
on public.mje_participants for each row execute function mje_private.record_pilot_email();

-- Only the verified Edge Function can claim an event. Concurrent attempts lose
-- the conditional update. No recipient address is read from participant data.
create function public.mje_claim_pilot_email(event_id uuid)
returns table (first_name text, template_id text)
language sql security invoker set search_path = '' as $$
  update public.mje_pilot_email_events e
  set status = 'sending', attempts = attempts + 1, attempted_at = now()
  from public.mje_participants p
  where e.id = event_id and e.participant_id = p.id and p.email_consent
    and e.status in ('ready','failed')
    and ((e.kind = 'registration' and p.status = 'pending')
      or (e.kind = 'approval' and p.status = 'approved'))
  returning p.first_name, p.role || case e.kind when 'registration' then '_welcome' else '_approval' end;
$$;
revoke all on function public.mje_claim_pilot_email(uuid) from public, anon, authenticated;
grant execute on function public.mje_claim_pilot_email(uuid) to service_role;
