const weeklyLinks = (() => {
  const get = (id) => document.getElementById(id);
  const person = get("weekly-person"),
    issue = get("issue-link"),
    revoke = get("revoke-link");
  const open = get("open-reply"),
    tools = get("link-tools"),
    message = get("link-message");
  const call = (action, week, participant) =>
    request(
      "/functions/v1/mje-weekly",
      "POST",
      { action, week, participant },
      true,
      null,
    );
  let revision = 0;
  function clear() {
    open.removeAttribute("href");
    tools.hidden = true;
    message.textContent = "";
    issue.disabled = true;
    revoke.hidden = true;
  }
  async function render(week, approved, responses) {
    const current = ++revision;
    clear();
    const prior = person.value;
    const eligible = approved.filter(
      (p) => p.email_consent && (p.role === "host" || p.share_consent),
    );
    const answers = new Map(responses.map((r) => [r.participant_id, r]));
    const received = eligible.filter((p) => answers.has(p.id));
    const declined = received.filter(
      (p) => !answers.get(p.id).friday_seats && !answers.get(p.id).lunch_seats,
    );
    get("weekly-counts").textContent =
      received.length +
      " of " +
      eligible.length +
      " eligible participants responded · " +
      declined.length +
      " unavailable · " +
      (eligible.length - received.length) +
      " awaiting response";
    person.replaceChildren(
      ...eligible.map(
        (p) =>
          new Option(
            p.first_name +
              " " +
              p.last_name +
              " · " +
              p.role +
              (answers.has(p.id) ? " · responded" : ""),
            p.id,
          ),
      ),
    );
    if (eligible.some((p) => p.id === prior)) person.value = prior;
    person.disabled = true;
    get("weekly-cutoff").textContent = "";
    if (!eligible.length) {
      message.textContent =
        "Approve a participant with email consent to test the weekly flow.";
      return;
    }
    let info;
    try {
      info = await call("list", week);
    } catch {}
    if (current !== revision) return;
    if (!info?.deadline || !Array.isArray(info.active)) {
      message.textContent = "Could not load links. Reload the week to retry.";
      return;
    }
    const deadline = new Date(info.deadline);
    const active = new Set(info.active);
    get("weekly-cutoff").textContent =
      "Deadline · " +
      deadline.toLocaleString("en-US", {
        timeZone: "America/New_York",
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) +
      " Eastern";
    function refresh() {
      clear();
      const exists = active.has(person.value);
      issue.textContent = exists ? "Replace test link" : "Create test link";
      if (get("week").value !== week) {
        message.textContent = "Load the selected week before creating a link.";
        return;
      }
      if (Date.now() >= deadline.getTime()) {
        message.textContent =
          "Responses closed. Load a future Saturday to test another week.";
        return;
      }
      issue.disabled = false;
      revoke.hidden = !exists;
      if (exists)
        message.textContent =
          "A link is active. Replacing it immediately disables the old link.";
    }
    async function manage(action) {
      const id = person.value;
      if (get("week").value !== week) return refresh();
      if (
        active.has(id) &&
        !confirm(
          action === "revoke"
            ? "Revoke this private link?"
            : "Replace this link? The old link will stop working.",
        )
      )
        return;
      issue.disabled = revoke.disabled = person.disabled = true;
      message.textContent = "Updating link…";
      let result;
      try {
        result = await call(action, week, id);
      } catch {}
      if (current !== revision) return;
      person.disabled = revoke.disabled = false;
      if (!result?.token && !result?.revoked) {
        clear();
        message.textContent =
          "Could not confirm the change. Reload the week to check the current link.";
        return;
      }
      if (action === "issue") active.add(id);
      else active.delete(id);
      refresh();
      if (get("week").value !== week) return;
      if (result.revoked) {
        message.textContent = "Link revoked. Saved responses are unchanged.";
        return;
      }
      open.href = "weekly.html#" + result.token;
      tools.hidden = false;
      message.textContent =
        "Link created. Open or copy it before leaving this selection.";
    }
    person.disabled = revoke.disabled = false;
    person.onchange = refresh;
    issue.onclick = () => manage("issue");
    revoke.onclick = () => manage("revoke");
    refresh();
  }
  get("week").addEventListener("change", () => {
    ++revision;
    clear();
    person.disabled = true;
    message.textContent = "Load the selected week to manage links.";
  });
  get("copy-reply").onclick = async () => {
    try {
      await navigator.clipboard.writeText(open.href);
      message.textContent = "Private link copied.";
    } catch {
      message.textContent =
        "Copy the address from “Open response form” instead.";
    }
  };
  return { render };
})();
