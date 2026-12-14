// Local disposable Postgres. Run with @electric-sql/pglite installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql as 'select null::uuid';
create table mje_staff(user_id uuid);
create table mje_participants(id uuid primary key default gen_random_uuid(), role text, status text default 'pending', first_name text, email_consent bool);
grant select on mje_staff to authenticated;
grant select on mje_participants to service_role;
`);
await db.exec(
  readFileSync(
    "supabase/migrations/20261214215930_mje_pilot_email_events.sql",
    "utf8",
  ),
);
const query = async (sql, ...params) => (await db.query(sql, params)).rows;
for (const role of ["host", "guest"]) {
  const [{ id }] = await query(
    "insert into mje_participants(role,first_name,email_consent) values ($1,'Sam',true) returning id",
    role,
  );
  const events = () =>
    query(
      "select * from mje_pilot_email_events where participant_id=$1 order by kind desc",
      id,
    );
  const [reg] = await events();
  assert.equal(reg.kind, "registration");
  const claim = async (event) =>
    query("select * from mje_claim_pilot_email($1)", event.id);
  await db.exec("set role authenticated");
  assert.deepEqual(await events(), []);
  await assert.rejects(claim(reg), /permission denied/);
  await assert.rejects(
    query("update mje_pilot_email_events set status='ready'"),
    /permission denied/,
  );
  await db.exec("set role service_role");
  assert.deepEqual(await claim(reg), [
    { first_name: "Sam", template_id: role + "_welcome" },
  ]);
  assert.deepEqual(await claim(reg), []);
  await db.exec("reset role");
  await query(
    "update mje_pilot_email_events set status='accepted' where id=$1",
    reg.id,
  );
  await query("update mje_participants set status='approved' where id=$1", id);
  const [, approval] = await events();
  assert.equal(approval.kind, "approval");
  assert.equal((await claim(approval))[0].template_id, role + "_approval");
  await query(
    "update mje_pilot_email_events set status='failed' where id=$1",
    approval.id,
  );
  assert.equal((await claim(approval)).length, 1);
  await query(
    "update mje_pilot_email_events set status='accepted' where id=$1",
    approval.id,
  );
  for (const status of ["pending", "approved", "approved"])
    await query(
      "update mje_participants set status=$2 where id=$1",
      id,
      status,
    );
  assert.equal((await events()).length, 2);
  assert.deepEqual(await claim(approval), []);
  await query("delete from mje_participants where id=$1", id);
  assert.deepEqual(await events(), []);
}
await db.exec(
  "insert into mje_participants(role,first_name,email_consent) values ('host','Sam',false),('guest','Lee',true);update mje_participants set status='rejected' where role='guest'",
);
assert.deepEqual(await query("select status from mje_pilot_email_events"), [
  { status: "skipped" },
  { status: "skipped" },
]);
await db.close();
console.log("Pilot event lifecycle and access checks passed");
