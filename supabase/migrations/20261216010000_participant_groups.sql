alter table public.mje_participants
 add column shabbat_observance text check(shabbat_observance in ('Yes','No','Discuss')),
 add column kosher_kitchen text check(kosher_kitchen in ('Yes','No','Discuss')),
 add column staff_notes text check(length(staff_notes)<=4000),
 add column approved_at timestamptz,
 add column spouse_name text check(length(spouse_name)<=100);
create function public.mje_registration_fields() returns trigger language plpgsql set search_path='' as $$
begin
 if (tg_op='INSERT' or new.neighborhood is distinct from old.neighborhood) and new.neighborhood not in ('Upper East Side','Upper West Side') then raise exception 'Choose UES or UWS';end if;
 if new.status='approved' and (tg_op='INSERT' or old.status<>'approved') then new.approved_at:=now();end if;
 return new;
end $$;
revoke execute on function public.mje_registration_fields() from public,anon,authenticated;
create trigger mje_registration_fields before insert or update on public.mje_participants for each row execute function public.mje_registration_fields();
alter table public.mje_responses add column companion_kind text, add column companion_name text;
alter table public.mje_matches
 add column party_size integer not null default 1 check(party_size in(1,2)),
 add column companion_id uuid references public.mje_participants(id) on delete cascade,
 add column companion_name text,
 add column attendance text check(attendance in ('attended','no_show')),
 add column companion_attendance text check(party_size=2 and companion_attendance in ('attended','no_show') or companion_attendance is null);
create unique index mje_companion_reservation on public.mje_matches(shabbat,meal,companion_id) where companion_id is not null and status<>'cancelled';
CREATE OR REPLACE FUNCTION public.mje_guard_match()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare h public.mje_participants; g public.mje_participants; cap int; demand int; occupied int; reply public.mje_responses;
begin
 if tg_op='UPDATE' and (old.host_id,old.guest_id,old.shabbat,old.meal,old.companion_id,old.party_size,old.companion_name) is distinct from (new.host_id,new.guest_id,new.shabbat,new.meal,new.companion_id,new.party_size,new.companion_name) then raise exception 'Cancel and rematch instead'; end if;
 if new.status='cancelled' then return new; end if;
 perform pg_advisory_xact_lock(726481);
 select * into h from public.mje_participants where id=new.host_id;
 select * into g from public.mje_participants where id=new.guest_id;
 if h.role is distinct from 'host' or g.role is distinct from 'guest' or h.status is distinct from 'approved' or g.status is distinct from 'approved' or g.share_consent is distinct from true then raise exception 'Both participants must be approved and guest consent is required'; end if;
 select case when new.meal='friday' then friday_seats else lunch_seats end into cap from public.mje_responses where participant_id=new.host_id and shabbat=new.shabbat;
 select case when new.meal='friday' then friday_seats else lunch_seats end into demand from public.mje_responses where participant_id=new.guest_id and shabbat=new.shabbat;
 select * into reply from public.mje_responses where participant_id=new.guest_id and shabbat=new.shabbat;
 new.party_size:=coalesce(demand,0);
 new.companion_name:=case when demand=2 then reply.companion_name end;
 if demand=2 and reply.companion_kind='guest' then
   if new.companion_id is null or new.companion_id=new.guest_id or not exists(select from public.mje_participants where id=new.companion_id and role='guest' and status='approved' and share_consent) then raise exception 'Link an approved companion'; end if;
   if exists(select from public.mje_responses where participant_id=new.companion_id and shabbat=new.shabbat and (case when new.meal='friday' then friday_seats else lunch_seats end)>0) then raise exception 'Companion has a separate request'; end if;
 elsif new.companion_id is not null then raise exception 'Unexpected companion'; end if;
 if exists(select from public.mje_matches where shabbat=new.shabbat and meal=new.meal and status<>'cancelled' and id<>new.id and (guest_id in (new.guest_id,new.companion_id) or companion_id in (new.guest_id,new.companion_id))) then raise exception 'Already matched';end if;
 if (new.attendance is not null or new.companion_attendance is not null) and (new.status<>'approved' or new.shabbat-(case new.meal when 'friday' then 1 else 0 end)>(now() at time zone 'America/New_York')::date) then raise exception 'Attendance unavailable';end if;
 select coalesce(sum(party_size),0) into occupied from public.mje_matches where host_id=new.host_id and shabbat=new.shabbat and meal=new.meal and status<>'cancelled' and id<>new.id;
 if coalesce(cap,0)<occupied+new.party_size or new.party_size not in (1,2) then raise exception 'No available seat or active guest request'; end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.mje_guard_response()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p public.mje_participants; pid uuid; wk date; f int; l int;
begin
 perform pg_advisory_xact_lock(726481);
 if tg_op='DELETE' then pid=old.participant_id;wk=old.shabbat;f=0;l=0; else pid=new.participant_id;wk=new.shabbat;f=new.friday_seats;l=new.lunch_seats;end if;
 if tg_op='UPDATE' and (new.participant_id<>old.participant_id or new.shabbat<>old.shabbat) then raise exception 'Cannot move a response';end if;
 select * into p from public.mje_participants where id=pid;
 if p.role='guest' and (f>2 or l>2) then raise exception 'Guest requests are limited to two seats per meal';end if;
 if exists(select 1 from public.mje_matches where shabbat=wk and status<>'cancelled' and (host_id=pid or guest_id=pid) group by meal having sum(party_size)>case when meal='friday' then f else l end) then raise exception 'Cancel affected matches before reducing availability';end if;
 if p.role='guest' and tg_op<>'DELETE' then
   if greatest(f,l)=2 then
     if coalesce(new.companion_kind,'') not in ('guest','spouse') or coalesce(length(btrim(new.companion_name)),0) not between 2 and 100 then raise exception 'Companion required';end if;
   else new.companion_name:=null;new.companion_kind:=null; end if;
   if exists(select from public.mje_matches where shabbat=wk and status<>'cancelled' and
      ((companion_id=pid and (case meal when 'friday' then f else l end)>0)
       or (guest_id=pid and (party_size<>(case meal when 'friday' then f else l end)
       or (tg_op='UPDATE' and party_size=2 and (new.companion_name,new.companion_kind) is distinct from (old.companion_name,old.companion_kind)))))) then raise exception 'Cancel before changing a reserved party'; end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.mje_guard_participant()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 perform pg_advisory_xact_lock(726481);
 if new.role<>old.role then raise exception 'Participant role cannot be changed';end if;
 if new.status<>'approved' or (new.role='guest' and not new.share_consent) then
 update public.mje_matches set status='cancelled' where status<>'cancelled' and (host_id=new.id or guest_id=new.id or companion_id=new.id);
 end if; return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.mje_weekly_reply(digest_hex text, answer jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    if greatest(fri,sat)>(case when person.role='guest' then 2 else 30 end)
       or length(note)>1000 then return jsonb_build_object('error','invalid'); end if;
    if person.role='guest' and greatest(fri,sat)=2 and (coalesce(answer->>'companionKind','') not in ('guest','spouse') or coalesce(length(btrim(answer->>'companionName')),0) not between 2 and 100) then return jsonb_build_object('error','invalid'); end if;
    if exists(select 1 from public.mje_matches where shabbat=inv.shabbat and status<>'cancelled'
        and (host_id=person.id or guest_id=person.id) group by meal
        having sum(party_size)>case when meal='friday' then fri else sat end)
      then return jsonb_build_object('error','matched'); end if;
    begin
    insert into public.mje_responses(participant_id,shabbat,friday_seats,lunch_seats,notes,companion_name,companion_kind,updated_at)
    values(person.id,inv.shabbat,fri,sat,note,case when person.role='guest' then btrim(answer->>'companionName') end,case when person.role='guest' then answer->>'companionKind' end,clock_timestamp())
    on conflict (participant_id,shabbat) do update set
      companion_name=excluded.companion_name,companion_kind=excluded.companion_kind,
      friday_seats=excluded.friday_seats,lunch_seats=excluded.lunch_seats,
      notes=case when person.role='guest' then excluded.notes else public.mje_responses.notes end,updated_at=excluded.updated_at returning * into prior;
    exception when raise_exception then return jsonb_build_object('error','matched'); end;
  end if;
  return jsonb_build_object('role',person.role,'firstName',person.first_name,'week',inv.shabbat,
    'spouseName',case when person.role='guest' then person.spouse_name end,'companionName',prior.companion_name,'companionKind',prior.companion_kind,'deadline',inv.expires_at,'friday',prior.friday_seats,'lunch',prior.lunch_seats,
    'notes',case when person.role='guest' then prior.notes end,'version',coalesce(md5(prior.updated_at::text || prior::text),'new'));
end;
$function$
;
CREATE OR REPLACE FUNCTION public.mje_host_email_preview(target uuid, actor uuid, operation text, confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  recipient text := case when operation='auto_guest' then 'guest' else 'host' end;
  data record;
  prior public.mje_match_email_tests%rowtype;
  message jsonb;
  ticket text;
  next_action text;
  n integer;
begin
  select m.party_size,m.host_id,m.guest_id,h.first_name as host,h.email,g.first_name as greeting,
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
      data.host,data.guest||case when data.party_size=2 then ' and one companion (2 seats)' else '' end,data.meal,data.meal_date,data.phone));
  if recipient='guest' then
    message := jsonb_build_object(
      'subject','[TEST] Your MJE Shabbat match — '||data.meal||' — '||data.meal_date,
      'body',format(E'Hi %s,\n\nYou have a match for %s on %s! Your host will reach out directly to coordinate the meal. If you have not heard from them by Thursday evening, please contact MJE.\n\nShabbat shalom,\nThe MJE Team',
        data.greeting,data.meal||case when data.party_size=2 then ' for you and your companion (2 seats)' else '' end,data.meal_date));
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
end $function$
;
insert into public.mje_email_templates(id,title,category,subject,body,status,sort_order) values
('application_declined','Application decision','Matching & follow-up','Thank you for your interest in MJE Shabbat Connections',$copy$Hi {{first_name}},

Thank you for taking the time to apply. We’re unable to approve your application for Shabbat Connections at this time. We’d be happy to talk with you about the decision and other ways to join the MJE community. Please reply if you’d like to connect.

Warmly,
The MJE Team$copy$,'draft',140)
on conflict(id) do nothing;
update public.mje_email_templates set body=replace(body,'{{guest_matches}}',E'{{guest_matches}}\n\nFor a two-seat match, please coordinate with the primary guest for both places.'),updated_at=now() where id='host_match' and status='draft';
update public.mje_email_templates set body=replace(body,'Your host will','If you requested two seats together, this match includes both of you. Your host will'),updated_at=now() where id='guest_match' and status='draft';
