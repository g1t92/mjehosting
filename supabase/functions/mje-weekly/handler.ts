const cors = {
  "Access-Control-Allow-Origin":
    "https://mjehosting-git-functional-mvp-mje6.vercel.app",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  Vary: "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (value: string) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function createWeeklyHandler(env: (name: string) => string | undefined) {
  return async (req: Request) => {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return json({ error: "invalid" }, 405);
    if (Number(req.headers.get("content-length")) > 8192)
      return json({ error: "invalid" }, 413);
    try {
      const input = await req.json();
      const { action } = input;
      const base = env("SUPABASE_URL")!;
      const key = env("SUPABASE_SERVICE_ROLE_KEY")!;
      const rpc = async (name: string, body: unknown) => {
        const response = await fetch(base + "/rest/v1/rpc/" + name, {
          method: "POST",
          headers: {
            apikey: key,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw Error("database");
        return response.json();
      };
      if (["list", "issue", "revoke"].includes(action)) {
        const auth = req.headers.get("authorization") || "";
        if (!auth.startsWith("Bearer ")) return json({ error: "staff" }, 401);
        const user = await fetch(base + "/auth/v1/user", {
          headers: { apikey: env("SUPABASE_ANON_KEY")!, Authorization: auth },
        });
        if (!user.ok) return json({ error: "staff" }, 401);
        const { id } = await user.json();
        if (
          !uuid.test(id) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(input.week) ||
          (action !== "list" && !uuid.test(input.participant))
        )
          return json({ error: "invalid" }, 400);
        const token =
          action === "issue"
            ? hex(crypto.getRandomValues(new Uint8Array(32)))
            : null;
        const result = await rpc("mje_weekly_manage", {
          staff_id: id,
          action,
          wk: input.week,
          pid: action === "list" ? null : input.participant,
          digest_hex: token ? await digest(token) : null,
        });
        if (result.error === "staff") return json({ error: "staff" }, 403);
        return json(
          token && result.deadline
            ? { deadline: result.deadline, token }
            : result,
        );
      }
      // This capability only grants access to the one reply bound to the hash.
      if (
        !["read", "save"].includes(action) ||
        typeof input.token !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.token)
      )
        return json({ error: "unavailable" });
      let answer = null;
      if (action === "save") {
        const { friday, lunch, notes, version } = input;
        if (
          ![friday, lunch].every(
            (n) => Number.isInteger(n) && n >= 0 && n <= 30,
          ) ||
          typeof notes !== "string" ||
          notes.length > 1000 ||
          typeof version !== "string" ||
          version.length > 32
        )
          return json({ error: "invalid" });
        const { companionName, companionKind } = input;
        if (
          companionName !== undefined &&
          (typeof companionName !== "string" ||
            companionName.length > 100 ||
            !["spouse", "guest"].includes(companionKind))
        )
          return json({ error: "invalid" });
        answer = {
          friday,
          lunch,
          notes,
          version,
          companionName,
          companionKind,
        };
      }
      return json(
        await rpc("mje_weekly_reply", {
          digest_hex: await digest(input.token),
          answer,
        }),
      );
    } catch {
      return json({ error: "request" }, 400);
    }
  };
}
