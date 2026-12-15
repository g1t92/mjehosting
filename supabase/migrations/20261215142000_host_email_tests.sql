create table public.mje_match_email_tests (
  match_id uuid not null references public.mje_matches(id) on delete cascade,
  audience text not null check (audience in ('host','guest')),
  attempt integer not null,
  staff_id uuid not null,
  status text not null default 'sending' check (status in ('sending','accepted','failed','unknown')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  provider_id text,
  primary key (match_id, audience, attempt)
);
alter table public.mje_match_email_tests enable row level security;
revoke all on public.mje_match_email_tests from public, anon, authenticated;
grant select,insert,update on public.mje_match_email_tests to service_role;

-- Serialize confirmations and bind the preview to current eligibility and history.
create function public.mje_host_email_preview(
  target uuid, actor uuid, operation text, confirmation text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  recipient text := case when operation='auto_guest' then 'guest' else 'host' end;
  data record;
  prior public.mje_match_email_tests%rowtype;
  message jsonb;
  ticket text;
  next_action text;
  n integer;
begin
  select m.host_id,m.guest_id,h.first_name as host,h.email,g.first_name as greeting,
         g.first_name || ' ' || g.last_name as guest,g.phone,
         case m.meal when 'friday' then 'Friday dinner' else 'Shabbat lunch' end as meal,
         m.shabbat - case m.meal when 'friday' then 1 else 0 end as meal_date
    into data
    from public.mje_matches m
    join public.mje_participants h on h.id=m.host_id
    join public.mje_participants g on g.id=m.guest_id
    join public.mje_staff s on s.user_id=actor
    where m.id=target and m.status='approved' and m.meal in ('friday','lunch')
      and h.role='host' and h.status='approved' and (recipient='guest' or h.email_consent)
      and (case when recipient='host' then h.email else g.email end) ~ '^[^[:space:]@,:;?]+@[^[:space:]@,:;?]+[.][^[:space:]@,:;?]+$'
      and g.role='guest' and g.status='approved' and g.share_consent
      and ((recipient='guest' and g.email_consent) or (recipient='host' and btrim(g.phone)<>'')) and btrim(g.first_name)<>'' and btrim(g.last_name)<>''
    for update of m for share of h,g,s;
  if not found then return null; end if;
  select * into prior from public.mje_match_email_tests
    where match_id=target and audience=recipient order by attempt desc limit 1;
  n := coalesce(prior.attempt,0)+1;
  next_action := case when n=1 then 'send' when prior.status='accepted' then 'resend'
                      when prior.status='failed' then 'retry' end;
  message := jsonb_build_object(
    'subject','[TEST] MJE Shabbat Connections — '||data.meal||' — '||data.meal_date,
    'body',format(E'Hi %s,\n\nThank you for hosting this Shabbat! We matched you with %s for %s on %s. Please reach out to your guest directly at %s to coordinate the meal.\n\nThank you!\nThe MJE Team',
      data.host,data.guest,data.meal,data.meal_date,data.phone));
  if recipient='guest' then
    message := jsonb_build_object(
      'subject','[TEST] Your MJE Shabbat match — '||data.meal||' — '||data.meal_date,
      'body',format(E'Hi %s,\n\nYou have a match for %s on %s! Your host will reach out directly to coordinate the meal. If you have not heard from them by Thursday evening, please contact MJE.\n\nShabbat shalom,\nThe MJE Team',
        data.greeting,data.meal,data.meal_date));
  end if;
  ticket := encode(sha256(convert_to(jsonb_build_array(target,actor,data,message,n,next_action)::text,'UTF8')),'hex');
  if operation='preview' then
    return message || jsonb_build_object('ticket',ticket,'action',next_action,
      'status',prior.status,'timestamp',coalesce(prior.finished_at,prior.started_at));
  end if;
  if operation in ('auto_host','auto_guest') then
    if n<>1 then return null; end if;
  elsif next_action is null or operation is distinct from next_action or ticket is distinct from confirmation then
    return null;
  end if;
  insert into public.mje_match_email_tests(match_id,audience,attempt,staff_id) values(target,recipient,n,actor);
  return message || jsonb_build_object('attempt',n);
end $$;
revoke all on function public.mje_host_email_preview(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.mje_host_email_preview(uuid,uuid,text,text) to service_role;
