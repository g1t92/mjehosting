// Node 24+. No network access or actual credentials needed.
import { createHandler } from "../supabase/functions/mje-test-email/handler.ts";
import assert from "node:assert/strict";
const event_id = "10000000-0000-4000-8000-000000000000";
const inbox = "pilot@example.test";
const config = {
  SUPABASE_URL: "https://test.invalid",
  SUPABASE_ANON_KEY: "public",
  SUPABASE_SERVICE_ROLE_KEY: "server",
  RESEND_API_KEY: "fake",
};
const handler = createHandler("pilot", inbox, [], (key) => config[key]);
let mode = "",
  status = "ready",
  sends = [],
  claims = 0;
globalThis.fetch = async (url, options) => {
  const headers = options.headers;
  if (url.endsWith("/auth/v1/user"))
    return Response.json({
      id: mode === "other" ? "other" : "pilot",
      email: inbox,
    });
  if (url.includes("mje_staff"))
    return Response.json(mode === "denied" ? [] : [{ user_id: "pilot" }]);
  if (url.includes("rpc/mje_claim")) {
    assert.equal(headers.Authorization, "Bearer server");
    assert.deepEqual(JSON.parse(options.body), { event_id });
    claims++;
    if (!["ready", "failed"].includes(status)) return Response.json([]);
    status = "sending";
    return Response.json([
      { first_name: "Sam <&>", template_id: "guest_welcome" },
    ]);
  }
  if (url.includes("mje_email_templates")) {
    assert.equal(headers.Authorization, "Bearer staff");
    assert(url.endsWith("id=eq.guest_welcome"));
    return Response.json([
      {
        subject: "Hi {{first_name}}",
        body: "Hi {{first_name}}",
        cta_label: "",
        cta_url: "",
      },
    ]);
  }
  if (url.includes("mje_pilot_email_events")) {
    assert.equal(headers.Authorization, "Bearer server");
    assert(url.includes("status=eq.sending"));
    status = JSON.parse(options.body).status;
    return Response.json([{ id: event_id }]);
  }
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(headers.Authorization, "Bearer fake");
  const body = JSON.parse(options.body);
  sends.push({ headers, body });
  if (mode === "outage") throw Error("network error");
  if (mode === "badKey") return Response.json({}, { status: 401 });
  return Response.json({ id: "mock-accepted" });
};
const call = (body = { event_id }, auth = true) =>
  handler(
    new Request("https://test.invalid", {
      method: "POST",
      headers: auth ? { authorization: "Bearer staff" } : {},
      body: JSON.stringify(body),
    }),
  );
assert.equal((await call({}, false)).status, 401);
for (mode of ["other", "denied"]) assert.equal((await call()).status, 403);
mode = "";
for (const input of [
  { event_id, to: inbox },
  { event_id: "invalid" },
  { event_id, template_id: "guest_welcome" },
  { template_id: "<bad>" },
])
  assert.equal((await call(input)).status, 400);
config.RESEND_API_KEY = "";
assert.equal((await call()).status, 503);
config.RESEND_API_KEY = "fake";
assert.equal(claims, 0);
assert.equal(sends.length, 0);
const replies = await Promise.all([call(), call()]);
assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
assert.equal(sends.length, 1);
assert.equal(status, "accepted");
assert.equal(sends[0].headers["Idempotency-Key"], "pilot-email/" + event_id);
assert.deepEqual(sends[0].body.to, [inbox]);
assert.match(sends[0].body.subject, /^\[TEST\] Hi Sam/);
assert.match(sends[0].body.html, /Sam &lt;&amp;&gt;/);
assert.equal((await call({ template_id: "guest_welcome" })).status, 200);
assert.match(sends.at(-1).body.html, /Hi Alex/);
mode = "badKey";
status = "ready";
assert.equal((await call()).status, 502);
assert.equal(status, "failed");
mode = "outage";
assert.equal((await call()).status, 500);
assert.equal(status, "unknown");
assert.equal((await call()).status, 409);
console.log("Mocked Edge Function checks passed");
