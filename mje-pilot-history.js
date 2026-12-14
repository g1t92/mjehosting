// Staff-only pilot events. Only a deliberate button click can invoke a test.
const pilotHistory = (() => {
  const states = {
    ready: "Ready for testing",
    sending: "Sending…",
    accepted: "Accepted by the email provider for the test inbox",
    failed:
      "Test failed. Check the template and email settings before retrying.",
    unknown:
      "Acceptance unconfirmed. Check the test inbox before taking further action.",
    skipped:
      "Skipped because consent or registration status changed, or consent was missing.",
  };
  const busy = new Set();

  async function list(participantId, includeWeekly = !participantId) {
    const filter = participantId
      ? "&participant_id=eq." + encodeURIComponent(participantId)
      : "";
    const lifecycle = db(
      "mje_pilot_email_events",
      "?select=id,participant_id,kind,status,attempted_at,created_at,attempts&order=created_at.asc" +
        filter,
    );
    if (!includeWeekly) return lifecycle;
    const weekly = db(
      "mje_weekly_test_events",
      "?select=id,participant_id,shabbat,status,attempted_at,attempts&order=attempted_at.asc" +
        filter,
    );
    const [events, invitations] = await Promise.all([lifecycle, weekly]);
    return events.concat(
      invitations.map((event) => ({ ...event, kind: "weekly" })),
    );
  }

  function show(parent, event) {
    const row = document.createElement("div");
    const note = document.createElement("p");
    note.setAttribute("role", "status");
    const label =
      event.kind === "weekly"
        ? "Weekly invitation · Shabbat " + shiftDate(event.shabbat, -1)
        : event.kind === "registration"
          ? "Registration acknowledgment"
          : "Approval welcome";
    const timestamp = new Date(event.attempted_at || event.created_at);
    const unconfirmed =
      event.status === "sending" && Date.now() - timestamp.getTime() > 120000;
    note.textContent =
      label +
      " · " +
      timestamp.toLocaleString() +
      " · " +
      (states[unconfirmed ? "unknown" : event.status] || states.unknown) +
      (event.attempts > 1 ? " · Attempts " + event.attempts : "");
    row.append(note);
    parent.append(row);
    if (event.kind === "weekly") {
      if (event.status === "failed")
        note.textContent += " Use Weekly response links to retry.";
      return;
    }
    if (!["ready", "failed"].includes(event.status)) return;

    const button = document.createElement("button");
    button.type = "button";
    button.textContent =
      (event.status === "failed" ? "Retry" : "Send") +
      (event.kind === "registration"
        ? " test acknowledgment"
        : " test welcome");
    row.append(button);
    button.onclick = async () => {
      if (busy.has(event.id)) return;
      busy.add(event.id);
      button.disabled = true;
      note.textContent = label + " · Sending to the test inbox…";
      let accepted = false;
      try {
        const result = await request(
          "/functions/v1/mje-test-email",
          "POST",
          { event_id: event.id },
          true,
          null,
        );
        accepted = result?.accepted === true;
      } catch {
        // Read the persisted result even when the HTTP response was lost.
      } finally {
        busy.delete(event.id);
      }
      try {
        const current = (await list(event.participant_id)).find(
          (item) => item.id === event.id,
        );
        if (current && current.status !== "ready") {
          const container = document.createElement("div");
          show(container, current);
          row.replaceWith(container.firstChild);
          return;
        }
      } catch {
        /* Keep the saved registration independent of history errors. */
      }
      if (accepted) {
        note.textContent =
          label +
          " · " +
          states.accepted +
          ". Check the directory profile for history.";
        button.remove();
      } else {
        note.textContent =
          "Test not confirmed. Check the inbox and refresh the directory profile. Only the pilot administrator can send tests.";
        button.disabled = false;
      }
    };
  }

  async function registration(card, id) {
    const container = document.createElement("div");
    container.style.marginBlock = "16px";
    card.append(container);
    try {
      const event = (await list(id)).find(
        (item) => item.kind === "registration",
      );
      if (event) return show(container, event);
    } catch {
      /* Registration is already saved. */
    }
    container.textContent =
      "Test history unavailable. Open the participant’s directory profile.";
  }
  return { list, show, registration };
})();
