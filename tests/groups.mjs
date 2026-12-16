import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const exec = (sql) => db.exec(sql);
const one = async (sql) => (await db.query(sql)).rows[0];
const [host, guest, other, match, actor] = Array.from({ length: 5 }, () =>
  randomUUID(),
);
await exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create table mje_participants(id uuid primary key,role text,first_name text,last_name text,status text,email text,phone text,neighborhood text,email_consent boolean default true,share_consent boolean default true);
create table mje_responses(participant_id uuid,shabbat date,friday_seats smallint,lunch_seats smallint,updated_at timestamptz,notes text,primary key(participant_id,shabbat));
create table mje_invites(participant_id uuid,shabbat date,token_hash text,revoked_at timestamptz,expires_at timestamptz);
create table mje_staff(user_id uuid);
insert into mje_staff values('${actor}');
create table mje_matches(id uuid primary key default gen_random_uuid(),host_id uuid,guest_id uuid,shabbat date,meal text,status text);
create table mje_email_templates(id text primary key,title text,category text,subject text,body text,status text,sort_order int,updated_at timestamptz);
`);
for (const f of [
  "20261215142000_host_email_tests",
  "20261216010000_participant_groups",
  "20261216020000_host_spouses",
  "20261216030000_private_host_households",
])
  await exec(readFileSync("supabase/migrations/" + f + ".sql", "utf8"));
await exec(`
create trigger guard_match before insert or update on mje_matches for each row execute function mje_guard_match();
create trigger guard_response before insert or update or delete on mje_responses for each row execute function mje_guard_response();
create trigger guard_person before update on mje_participants for each row execute function mje_guard_participant();
insert into mje_participants(id,role,first_name,last_name,status,email,phone,neighborhood) values
('${host}','host','Alex','Sample','approved','host@example.test','5551001234','Upper East Side'),
('${guest}','guest','Ruth','Sample','approved','guest@example.test','5551001235','Upper West Side'),
('${other}','guest','Eli','Sample','approved','eli@example.test','5551001236','Upper West Side');
insert into mje_invites values('${guest}','2099-01-03','test',null,now()+interval '1 hour');
`);
const reply = async (data) =>
  (
    await one(
      `select mje_weekly_reply('test','${JSON.stringify(data)}') as reply`,
    )
  ).reply;
assert.equal(
  (await reply({ version: "new", friday: 2, lunch: 1 })).error,
  "invalid",
);
const party = await reply({
  version: "new",
  friday: 2,
  lunch: 1,
  companionName: "Example Spouse",
  companionKind: "spouse",
});
assert.equal(party.friday, 2);
assert.equal(party.companionName, "Example Spouse");
await exec(
  `insert into mje_responses(participant_id,shabbat,friday_seats,lunch_seats) values('${host}','2099-01-03',1,0);`,
);
const reserve = `insert into mje_matches(id,host_id,guest_id,shabbat,meal,status) values('${match}','${host}','${guest}','2099-01-03','friday','suggested')`;
await assert.rejects(exec(reserve), /available seat/);
await exec(
  `update mje_responses set friday_seats=2 where participant_id='${host}'`,
);
await exec(reserve);
await assert.rejects(
  exec(
    `update mje_responses set friday_seats=1 where participant_id='${host}'`,
  ),
  /Cancel/,
);
assert.equal((await reply({ ...party, friday: 1 })).error, "matched");
assert.equal((await reply({ ...party, notes: "updated" })).friday, 2);
await exec("update mje_matches set status='approved'");
await assert.rejects(
  exec("update mje_matches set attendance='attended'"),
  /Attendance/,
);
await assert.rejects(exec("update mje_participants set spouse_first_name='Lee' where role='host'"),/host_spouse_details/);
await exec("update mje_participants set spouse_first_name='Lee',spouse_last_name='Jones',spouse_email='lee@example.test',spouse_phone='5552222222' where role='host'");
for (const op of ["preview", "auto_guest"]) {
  const msg = (
    await one(
      `select mje_host_email_preview('${match}','${actor}','${op}',null) as result`,
    )
  ).result;
  assert.match(msg.body, /2 seats/);
  if(op==="auto_guest") {
    assert.match(msg.body,/Your host will reach out directly/);
    assert.doesNotMatch(msg.subject + msg.body,/Alex|Sample|Lee|Jones|5551001234|host@example/);
  }
  assert.doesNotMatch(msg.body,/5552222222|lee@example/);
  assert.doesNotMatch(msg.body, /Example Spouse/);
}
await exec(`update mje_matches set status='cancelled';
insert into mje_responses(participant_id,shabbat,friday_seats,lunch_seats,companion_kind,companion_name) values
('${guest}','2024-01-06',2,0,'guest','Eli Sample'),('${host}','2024-01-06',4,0,null,null);
`);
const link = `insert into mje_matches(host_id,guest_id,shabbat,meal,status,companion_id) values('${host}','${guest}','2024-01-06','friday','approved','${other}')`;
await exec(link);
await assert.rejects(exec(link), /Already matched/);
await assert.rejects(
  exec(
    `insert into mje_responses(participant_id,shabbat,friday_seats,lunch_seats) values('${other}','2024-01-06',1,0)`,
  ),
  /Cancel/,
);
await exec(
  "update mje_matches set attendance='attended',companion_attendance='no_show' where status='approved'",
);
assert.equal(
  (await one("select party_size from mje_matches where status='approved'"))
    .party_size,
  2,
);
await exec(`update mje_participants set status='rejected' where id='${other}'`);
assert.equal(
  (
    await one(
      "select count(*)::int as n from mje_matches where status='approved'",
    )
  ).n,
  0,
);
await db.close();
console.log("Party, capacity, consent, email and attendance checks passed");
