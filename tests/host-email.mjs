import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createHandler } from "../supabase/functions/mje-host-email/handler.ts";
const db = new PGlite();
const [id, host, guest, match] = Array.from({ length: 4 }, () => randomUUID());
const email = "pilot@example.test";
await db.exec(
  `
create role anon; create role authenticated; create role service_role bypassrls;
create table mje_matches(id uuid primary key,host_id uuid,guest_id uuid,status text,meal text,shabbat date);
create table mje_staff(user_id uuid);
create table mje_participants(id uuid,role text,status text,first_name text,last_name text,phone text,email text,email_consent boolean,share_consent boolean);
insert into mje_staff values ('${id}');
insert into mje_matches values ('${match}','${host}','${guest}','approved','friday','2099-01-03');
insert into mje_participants values ('${host}','host','approved','Alex','Test','','host@example.test',true,false),('${guest}','guest','approved','Ruth','Example','5551234567','',false,true);
` +
    readFileSync(
      "supabase/migrations/20261215142000_host_email_tests.sql",
      "utf8",
    ),
);
const handle = createHandler(
  createHash("sha256")
    .update(id + ":" + email)
    .digest("hex"),
  () => "https://fake.test",
);
let staff = true,
  account = email,
  code = 200;
const sends = [];
global.fetch = async (url, opts) => {
  const data = JSON.parse(opts.body || "{}");
  if (url.endsWith("/user")) return Response.json({ id, email: account });
  if (url.includes("mje_staff"))
    return Response.json(staff ? [{ user_id: id }] : []);
  if (url.includes("/rpc/"))
    return Response.json(
      (
        await db.query("select mje_host_email_preview($1,$2,$3,$4) as p", [
          data.target,
          data.actor,
          data.operation,
          data.confirmation,
        ])
      ).rows[0].p,
    );
  if (opts.method === "PATCH")
    return Response.json(
      (
        await db.query(
          "update mje_host_email_tests set status=$1,finished_at=$2,provider_id=$3 where attempt=$4 and status='sending' returning status",
          [
            data.status,
            data.finished_at,
            data.provider_id,
            new URL(url).searchParams.get("attempt").slice(3),
          ],
        )
      ).rows,
    );
  assert.equal(url, "https://api.resend.com/emails");
  sends.push(data);
  return Response.json({ id: "fake" }, { status: code });
};
const call = (action = "preview", ticket, extra = {}) =>
  handle(
    new Request("https://fake.test", {
      method: "POST",
      headers: { Authorization: "Bearer test" },
      body: JSON.stringify({ match, action, ticket, ...extra }),
    }),
  );
const preview = async () => (await call()).json();
assert.equal(
  (await handle(new Request("https://fake.test", { method: "POST" }))).status,
  401,
);
staff = false;
assert.equal((await call()).status, 403);
staff = true;
account = "other@example.test";
assert.equal((await call()).status, 403);
account = email;
assert.equal((await call("preview", null, { to: "other" })).status, 400);
const p = await preview();
assert.match(p.body, /Ruth Example.*Friday dinner.*2099-01-02.*5551234567/);
for (const [table, field, value, restore] of [
  ["mje_matches", "status", "'cancelled'", "'approved'"],
  ["mje_participants", "share_consent", "false", "role='guest'"],
  ["mje_participants", "email_consent", "false", "role='host'"],
]) {
  await db.exec("update " + table + " set " + field + "=" + value);
  assert.equal((await call("send", p.ticket)).status, 409);
  await db.exec("update " + table + " set " + field + "=" + restore);
}
await db.exec("update mje_matches set meal='lunch'");
assert.equal((await call("send", p.ticket)).status, 409);
const lunch = await preview();
assert.match(lunch.body, /Shabbat lunch on 2099-01-03/);
assert.deepEqual(
  (await Promise.all([call("send", lunch.ticket), call("send", lunch.ticket)]))
    .map((r) => r.status)
    .sort(),
  [200, 409],
);
assert.equal(sends.length, 1);
assert.deepEqual(sends[0].to, [email]);
assert.equal(sends[0].text, lunch.body);
const again = await preview();
assert.equal(again.status, "accepted");
assert.ok(again.timestamp);
assert.equal((await call("send", again.ticket)).status, 409);
code = 422;
assert.equal(
  (await (await call("resend", again.ticket)).json()).status,
  "failed",
);
code = 500;
assert.equal(
  (await (await call("retry", (await preview()).ticket)).json()).status,
  "unknown",
);
assert.equal((await preview()).action, null);
assert.equal(sends.length, 3);
await db.close();
console.log("Host email integration passed");
