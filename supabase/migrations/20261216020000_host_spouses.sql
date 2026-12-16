alter table public.mje_participants
 add column spouse_first_name text,
 add column spouse_last_name text,
 add column spouse_email text,
 add column spouse_phone text,
 add column spouse_share_consent boolean not null default false,
 add column spouse_email_consent boolean not null default false,
 add constraint host_spouse_details check (
   (spouse_first_name is null and spouse_last_name is null and spouse_email is null
    and spouse_phone is null and not spouse_share_consent and not spouse_email_consent)
   or (role='host' and spouse_share_consent
    and coalesce(length(btrim(spouse_first_name)),0) between 1 and 80
    and coalesce(length(btrim(spouse_last_name)),0) between 1 and 80
    and (spouse_email is null or (length(spouse_email)<=254 and spouse_email ~ '^[^[:space:]@,:;?]+@[^[:space:]@,:;?]+[.][^[:space:]@,:;?]+$'))
    and (spouse_phone is null or (length(spouse_phone)<=32 and length(regexp_replace(spouse_phone,'[^0-9]','','g'))>=7))
    and (not spouse_email_consent or spouse_email is not null))
 );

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
  select m.party_size,m.host_id,m.guest_id,h.first_name as host,
         case when h.spouse_share_consent then
           h.first_name || case when h.last_name=h.spouse_last_name then '' else ' '||h.last_name end
           || ' & ' || h.spouse_first_name || ' ' || h.spouse_last_name
         else h.first_name || ' ' || h.last_name end as household,h.email,g.first_name as greeting,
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
      'body',format(E'Hi %s,\n\nYou’ve been matched with %s for %s on %s! Your host will reach out directly to coordinate the meal. If you have not heard from them by Thursday evening, please contact MJE.\n\nShabbat shalom,\nThe MJE Team',
        data.greeting,data.household,data.meal||case when data.party_size=2 then ' for you and your companion (2 seats)' else '' end,data.meal_date));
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
