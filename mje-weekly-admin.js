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
  const send = get("send-invite"),
    resultNote = get("invite-result");
  let revision = 0,
    sending = false;
  function clear() {
    sundaySms.reset();
    open.removeAttribute("href");
    tools.hidden = true;
    message.textContent = "";
    send.disabled = issue.disabled = true;
    revoke.hidden = true;
  }
  async function render(week, approved, responses) {
    const current = ++revision;
    resultNote.textContent = "";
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
      if (selectedWeek() !== week) {
        message.textContent = "Load the selected week before creating a link.";
        return;
      }
      if (Date.now() >= deadline.getTime()) {
        message.textContent =
          "Responses closed. Load a future Friday to test another week.";
        return;
      }
      sundaySms.bind(
        eligible.find((p) => p.id === person.value),
        week,
        deadline,
        exists,
      );
      issue.disabled = revoke.disabled = sending;
      send.disabled = sending || exists;
      revoke.hidden = !exists;
      if (exists)
        message.textContent =
          "A private link is active. To create a new test, replace the link first. This will disable the previous link.";
    }
    async function manage(action) {
      const id = person.value;
      if (selectedWeek() !== week) return refresh();
      if (
        active.has(id) &&
        !confirm(
          action === "revoke"
            ? "Revoke this private link?"
            : "Replace this link? The old link will stop working.",
        )
      )
        return;
      const reopenSms = !get("sms-panel").hidden;
      sundaySms.reset();
      send.disabled = issue.disabled = revoke.disabled = person.disabled = true;
      resultNote.textContent = "";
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
      if (selectedWeek() !== week) return;
      if (result.revoked) {
        message.textContent = "Link revoked. Saved responses are unchanged.";
        return;
      }
      open.href = "weekly.html#" + result.token;
      tools.hidden = false;
      if (reopenSms) get("preview-sms").click();
      send.disabled = sending;
      message.textContent =
        "Link created. Preview the Sunday text, email the invitation, open the form or copy this link before leaving the selection.";
    }
    person.disabled = revoke.disabled = false;
    send.onclick = async () => {
      if (sending || send.disabled || current !== revision) return;
      if (selectedWeek() !== week || Date.now() >= deadline.getTime())
        return refresh();
      const id = person.value;
      const token = open.hash.slice(1);
      if (active.has(id) && !token) return refresh();
      sundaySms.reset();
      sending = true;
      send.disabled = person.disabled = issue.disabled = revoke.disabled = true;
      send.textContent = "Sending…";
      message.textContent = "";
      resultNote.dataset.error = "false";
      resultNote.textContent =
        "Sending the weekly invitation to the test inbox…";
      let accepted = false;
      try {
        const result = await request(
          "/functions/v1/mje-test-email",
          "POST",
          { weekly: { participant: id, week, token: token || undefined } },
          true,
          null,
        );
        accepted = result?.accepted === true;
      } catch {
        // A lost response may mean the provider already accepted the message.
      } finally {
        sending = false;
        send.textContent = "Send test invitation";
      }
      if (current !== revision) {
        if (selectedWeek() === week)
          message.textContent =
            "Check invitation history in the participant’s directory profile.";
        return;
      }
      // Refresh the private link status. Profiles load history on demand.
      let loaded = false;
      try {
        await load();
        loaded = true;
      } catch {}
      if (selectedWeek() !== week || person.value !== id) return;
      resultNote.dataset.error = String(!accepted);
      resultNote.textContent = accepted
        ? "Test invitation accepted by the email provider. Check the designated test inbox."
        : "Test invitation unconfirmed. Check the participant’s directory profile and the test inbox before retrying. Only the pilot administrator can send tests.";
      if (!loaded)
        resultNote.textContent +=
          " Load the week again to refresh link status.";
    };
    person.onchange = () => {
      resultNote.textContent = "";
      refresh();
    };
    issue.onclick = () => manage("issue");
    revoke.onclick = () => manage("revoke");
    refresh();
  }
  get("week").addEventListener("change", () => {
    ++revision;
    resultNote.textContent = "";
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
