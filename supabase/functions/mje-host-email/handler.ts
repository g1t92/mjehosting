const origin = "https://mjehosting-git-functional-mvp-mje6.vercel.app";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  Vary: "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
type Env = (key: string) => string | undefined;
export function createHandler(pilotHash: string, env: Env) {
  return async (req: Request) => {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST")
      return json({ error: "Method not allowed" }, 405);
    try {
      const auth = req.headers.get("authorization") || "";
      if (!auth.startsWith("Bearer "))
        return json({ error: "Staff sign-in required" }, 401);
      const base = env("SUPABASE_URL")!,
        key = env("SUPABASE_ANON_KEY")!;
      const headers = { apikey: key, Authorization: auth };
      const who = await fetch(base + "/auth/v1/user", { headers });
      if (!who.ok) return json({ error: "Sign in again" }, 401);
      const user = await who.json();
      const inbox = user.email?.toLowerCase();
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(user.id + ":" + inbox),
      );
      const restricted =
        !inbox ||
        Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("") !== pilotHash;
      const input = await req.json();
      if (restricted && input?.action !== "approve")
        return json(
          { error: "Test delivery is restricted to the pilot administrator" },
          403,
        );
      const staff = await fetch(base + "/rest/v1/mje_staff?select=user_id", {
        headers,
      });
      if (
        !staff.ok ||
        !(await staff.json()).some(
          (x: { user_id: string }) => x.user_id === user.id,
        )
      )
        return json({ error: "Staff access required" }, 403);
      const { match, action, ticket } = input ?? {};
      if (
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(match) ||
        typeof match !== "string" ||
        !["approve", "preview", "send", "retry", "resend"].includes(action) ||
        Object.keys(input).some(
          (k) => !["match", "action", "ticket"].includes(k),
        ) ||
        (action !== "approve" &&
          action !== "preview" &&
          (typeof ticket !== "string" || !/^[a-f0-9]{64}$/.test(ticket)))
      )
        return json({ error: "Invalid request" }, 400);
      const service = env("SUPABASE_SERVICE_ROLE_KEY"),
        api = env("RESEND_API_KEY");
      if (action === "approve") {
        // Use the staff JWT so the existing match policies and guards still apply.
        const approved = await fetch(
          base +
            "/rest/v1/mje_matches?id=eq." +
            match +
            "&status=eq.suggested&select=id",
          {
            method: "PATCH",
            headers: {
              ...headers,
              "Content-Type": "application/json",
              Prefer: "return=representation",
            },
            body: JSON.stringify({ status: "approved" }),
          },
        );
        if (!approved.ok || (await approved.json()).length !== 1)
          return json({ error: "Match unavailable or already processed" }, 409);
        if (restricted || !service || !api)
          return json({ host: "unavailable", guest: "unavailable" });
      }
      if (!service || !api)
        return json({ error: "Test delivery unavailable" }, 503);
      const rest = (path: string, body: unknown, method = "POST") =>
        fetch(base + "/rest/v1/" + path, {
          method,
          headers: {
            apikey: service,
            Authorization: "Bearer " + service,
            "Content-Type": "application/json",
            ...(method === "PATCH" ? { Prefer: "return=representation" } : {}),
          },
          body: JSON.stringify(body),
        });
      const deliver = async (audience: "host" | "guest") => {
        const result = await rest("rpc/mje_host_email_preview", {
          target: match,
          actor: user.id,
          operation: action === "approve" ? "auto_" + audience : action,
          confirmation: action === "approve" ? null : (ticket ?? null),
        });
        if (!result.ok) return json({ error: "Unable to check match" }, 503);
        const message = await result.json();
        if (!message && action === "approve")
          return json({ status: "skipped" });
        if (!message)
          return json({ error: "Match unavailable or preview expired" }, 409);
        if (action === "preview") return json({ ...message, to: inbox });
        let status = "unknown",
          provider_id = null;
        try {
          const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            signal: AbortSignal.timeout(12000),
            headers: {
              Authorization: "Bearer " + api,
              "Content-Type": "application/json",
              "Idempotency-Key":
                audience + "-test/" + match + "/" + message.attempt,
            },
            body: JSON.stringify({
              from: "MJE Shabbat Connections <onboarding@resend.dev>",
              to: [inbox],
              subject: message.subject,
              text: message.body,
            }),
          });
          if (response.ok) {
            const { id } = await response.json();
            if (typeof id === "string" && id) {
              status = "accepted";
              provider_id = id;
            }
          } else if ([400, 401, 403, 422, 429].includes(response.status))
            status = "failed";
        } catch {
          /* An ambiguous result must remain locked. */
        }
        const timestamp = new Date().toISOString();
        const saved = await rest(
          "mje_match_email_tests?audience=eq." +
            audience +
            "&match_id=eq." +
            match +
            "&attempt=eq." +
            message.attempt +
            "&status=eq.sending",
          { status, finished_at: timestamp, provider_id },
          "PATCH",
        );
        if (!saved.ok || (await saved.json()).length !== 1) throw Error();
        return json({ status, timestamp });
      };
      if (action !== "approve") return await deliver("host");
      const results = await Promise.allSettled(
        ["host", "guest"].map(async (role) => {
          const response = await deliver(role as "host" | "guest");
          return response.ok ? (await response.json()).status : "unknown";
        }),
      );
      const outcome = (i: number) => {
        const result = results[i];
        return result.status === "fulfilled" ? result.value : "unknown";
      };
      return json({ host: outcome(0), guest: outcome(1) });
    } catch {
      return json({ error: "Check test history before trying again" }, 503);
    }
  };
}
