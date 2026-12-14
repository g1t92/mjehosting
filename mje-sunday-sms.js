// Only a deliberate send click can enter the Twilio path. Preview never
// creates or rotates an invitation. Tokens stay in the existing link tools.
const sundaySms = (() => {
  const get = (id) => document.getElementById(id);
  const preview = get("preview-sms"),
    panel = get("sms-panel"),
    note = get("sms-note"),
    bubble = get("sms-bubble"),
    send = get("send-sms"),
    testLink = get("sms-link-action");
  let revision = 0,
    busy = false;
  function close() {
    ++revision;
    panel.hidden = true;
    bubble.replaceChildren();
    note.textContent = "";
    send.hidden = testLink.hidden = true;
    send.onclick = testLink.onclick = null;
    preview.textContent = "Preview Sunday text";
    preview.setAttribute("aria-expanded", "false");
  }
  function reset() {
    close();
    preview.disabled = true;
    preview.onclick = null;
  }
  const errors = {
    closed: "The Tuesday deadline has passed. Load a future Friday.",
    staff: "Sign in to the pilot as a staff member.",
    ineligible: "This test requires approval and SMS consent.",
    link: "This private link is no longer active. Reload the week.",
    changed: "The details changed. Reload the week and preview again.",
    attempted:
      "A test was already attempted for this link. Check the test phone before replacing it.",
    disabled:
      "Test texting is off. The pilot administrator must configure Twilio first.",
  };
  const outcomes = {
    accepted: "Twilio accepted this test. Check the test phone for delivery.",
    failed: "Twilio rejected the test. Check the sender and test number.",
    sending: "A test was already started. Check Twilio before trying again.",
    unknown:
      "Delivery is unconfirmed. Check Twilio and the test phone before trying again.",
  };
  function bind(person, week, deadline, active) {
    reset();
    if (!person) return;
    preview.disabled = false;
    preview.onclick = async () => {
      if (!panel.hidden) {
        close();
        return;
      }
      const current = ++revision;
      const valid = () =>
        current === revision &&
        selectedWeek() === week &&
        get("weekly-person").value === person.id;
      panel.hidden = false;
      preview.textContent = "Close SMS preview";
      preview.setAttribute("aria-expanded", "true");
      bubble.hidden = true;
      if (!person.sms_consent) {
        note.textContent = errors.ineligible;
        return;
      }
      if (Date.now() >= deadline.getTime()) {
        note.textContent = errors.closed;
        return;
      }
      const token = get("open-reply").hash.slice(1) || undefined;
      const params = { participant: person.id, week, token };
      const invoke = (extra) =>
        request(
          "/functions/v1/mje-test-sms",
          "POST",
          { ...params, ...extra },
          true,
          null,
        );
      note.textContent = "Preparing preview…";
      let result;
      try {
        result = await invoke({ action: "preview" });
      } catch {}
      if (!valid()) return;
      if (!result?.prefix) {
        note.textContent =
          errors[result?.error] ||
          "Preview unavailable. Check your staff session and try again.";
        return;
      }
      bubble.hidden = false;
      bubble.append(result.prefix);
      if (token) {
        const link = document.createElement("a");
        link.href = get("open-reply").href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent =
          person.role === "host" ? "Share availability" : "Request a meal";
        bubble.append(link);
      } else bubble.append("[Private response link]");
      bubble.append(result.suffix);
      const ready = result.enabled === true;
      note.textContent = ready
        ? "Only the fixed pilot test phone can receive this text."
        : "Preview only. SMS sending is off. No text was sent.";
      if (!token) {
        note.textContent += active
          ? " Replacing the current link disables it everywhere, including in earlier emails."
          : " Create a link to try the form here without sending a text.";
        testLink.hidden = false;
        testLink.textContent = active
          ? "Replace test link for preview"
          : "Create link for preview";
        testLink.onclick = () => {
          if (valid()) get("issue-link").click();
        };
        return;
      }
      if (result.previous) {
        note.textContent = outcomes[result.previous] || outcomes.unknown;
        return;
      }
      if (!ready || !result.previewHash) return;
      send.hidden = false;
      send.disabled = busy;
      send.onclick = async () => {
        if (!valid() || busy || send.disabled) return;
        if (Date.now() >= deadline.getTime()) {
          note.textContent = errors.closed;
          send.disabled = true;
          return;
        }
        if (!confirm("Send one Sunday test text to the configured test phone?"))
          return;
        busy = send.disabled = true;
        note.textContent = "Submitting test to Twilio…";
        let response;
        try {
          response = await invoke({
            action: "send",
            previewHash: result.previewHash,
          });
        } catch {
        } finally {
          busy = false;
        }
        if (!valid()) return;
        note.textContent =
          errors[response?.error] ||
          outcomes[response?.status] ||
          outcomes.unknown;
      };
    };
  }
  return { bind, reset };
})();
