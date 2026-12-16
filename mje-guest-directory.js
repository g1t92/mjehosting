// The staff directory and the dashboard use the same registration records.
// Page with a stable tie-breaker so older registrations remain accessible.
async function listParticipants(role = null) {
  const filter =
    role === "participant"
      ? "&status=eq.pending"
      : role
        ? "&role=eq." + role
        : "";
  const columns = role
    ? "*"
    : "id,role,first_name,last_name,status,neighborhood,spouse_first_name,spouse_last_name,spouse_name,phone,email_consent,sms_consent,share_consent";
  const rows = [];
  const limit = 500;
  for (;;) {
    const batch = await db(
      "mje_participants",
      "?select=" +
        columns +
        "&order=created_at.desc,id.asc" +
        filter +
        "&limit=" +
        limit +
        "&offset=" +
        rows.length,
    );
    rows.push(...batch);
    if (batch.length < limit) return rows;
  }
}

const peopleDirectory = (() => {
  const get = (id) => document.getElementById(id);
  const search = get("people-search"),
    statusFilter = get("people-status");
  const list = get("people-list"),
    count = get("people-count"),
    refresh = get("people-refresh");
  const states = {
    approved: "Approved",
    pending: "Pending vetting",
    rejected: "Rejected or deactivated",
  };
  const dates = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
  });
  let role = null,
    people = [],
    revision = 0,
    changed = false;

  function addPerson(p, reopen) {
    const details = el("details", undefined, list);
    const summary = el("summary", undefined, details);
    el(
      "strong",
      name(p) + (role === "participant" ? " · " + p.role : ""),
      summary,
    );
    el("span", p.email, summary).className = "muted";
    el("span", p.neighborhood, summary).className = "muted";
    el("span", states[p.status], summary).className = "tag " + p.status;
    const info = el("div", undefined, details);
    info.className = "people-info";
    el("p", "Phone · " + p.phone, info);
    if (p.created_at)
      el("p", "Registered · " + dates.format(new Date(p.created_at)), info);
    if (p.connection) el("p", "MJE connection · " + p.connection, info);
    const consents = [
      [p.email_consent, "email"],
      [p.sms_consent, "texts"],
      [
        p.role === "guest" && p.share_consent,
        "sharing contact details with a matched host",
      ],
    ]
      .filter(([allowed]) => allowed)
      .map(([, label]) => label);
    el("p", "Consent on file · " + (consents.join(", ") || "None"), info);
    participantTools.profile(info,p);
    userEditor(info, p, async (action) => {
      changed = true;
      if (action === "spouse" && details.isConnected) {
        if (!name(p).toLowerCase().includes(search.value.trim().toLowerCase()) && p.role === "host") search.value = "";
        render(p.id);
        const open = list.querySelector("details[open] .people-info");
        if (open) {
          const saved = el("p", p.spouse_first_name || p.spouse_name ?
            "Spouse details saved." : "Spouse removed.", open);
          saved.setAttribute("role", "status");
          open.addEventListener("input", () => saved.remove(), {once:true});
          saved.style.cssText = "background:#e1f4ec;color:#11543d;padding:12px;font-weight:700";
          open.prepend(saved);
          saved.tabIndex = -1;
          saved.focus();
          saved.scrollIntoView({block:"nearest"});
        }
        return;
      }
      if (get("people-directory").hidden) {
        await load();
        changed = false;
      } else {
        await loadPeople(role, undefined, p.id);
        if (!list.childElementCount) return;
        const result = get("people-result");
        result.textContent = {
          updated: "Saved changes for " + name(p) + ".",
          approved: "Approved " + name(p) + ".",
          pending: "Returned " + name(p) + " to pending vetting.",
          rejected: name(p) + " is no longer active.",
          deleted: "Permanently deleted " + name(p) + ".",
        }[action];
        if (action === "approved" && role === "participant") {
          result.append(" ");
          el("a", "Open the " + p.role + " directory for the test welcome.", result)
            .href = "#" + p.role + "-directory";
        }
      }
    });
    details.addEventListener("toggle", async () => {
      if (!details.open || info.querySelector(".history")) return;
      const history = el("section", undefined, info);
      history.className = "history";
      el("h3", "Test email history", history);
      const note = el("p", "Loading history…", history);
      try {
        const events = (await pilotHistory.list(p.id, true)).filter(
          (e) => e.participant_id === p.id,
        );
        if (!events.length) {
          note.textContent = "No test emails yet.";
          return;
        }
        note.remove();
        for (const event of events) pilotHistory.show(history, event);
      } catch {
        note.textContent =
          "Test email history unavailable. Refresh the list to retry.";
      }
    });
    if (reopen === p.id) {
      details.open = true;
      summary.focus();
    }
  }

  function render(reopen) {
    if (refresh.disabled) return;
    const query = search.value.trim().toLowerCase();
    const phone = /^[+()\s.\d-]+$/.test(query) ? query.replace(/\D/g, "") : "";
    const filtered = people.filter((p) => {
      if (statusFilter.value && statusFilter.value !== p.status) return false;
      return (
        [name(p), p.email, p.phone, p.neighborhood].some((v) =>
          v?.toLowerCase().includes(query),
        ) ||
        (phone && p.phone?.replace(/\D/g, "").includes(phone))
      );
    });
    count.textContent =
      filtered.length +
      " of " +
      people.length +
      " " +
      role +
      (people.length === 1 ? "" : "s");
    list.replaceChildren();
    if (!filtered.length)
      el(
        "div",
        people.length
          ? "No " + role + "s match these filters."
          : "No " + role + " registrations yet.",
        list,
      ).className = "empty";
    filtered.forEach((p) => addPerson(p, reopen));
  }

  async function loadPeople(nextRole = role, preset, reopen) {
    role = nextRole;
    const pending = role === "participant";
    if (preset !== undefined) {
      search.value = "";
      statusFilter.value = preset;
    }
    get("people-result").textContent = "";
    get("people-filter-label").hidden = pending;
    get("people-heading").textContent = pending
      ? "Pending vetting"
      : (role === "host" ? "Host" : "Guest") + " directory";
    get("people-description").textContent = pending
      ? "Host and guest applications awaiting staff review."
      : "All " +
        role +
        " registrations across all weeks. Open a profile to see details and test email history.";
    get("people-search-label").textContent = "Search " + role + "s";
    const current = ++revision;
    list.replaceChildren();
    people = [];
    count.textContent = "Loading " + role + "s…";
    refresh.disabled = true;
    try {
      if (!(await staff())) throw Error();
      const records = await listParticipants(role);
      if (current !== revision) return;
      people = records
        .filter((p) => (pending ? p.status === "pending" : p.role === role))
        .sort(
          (a, b) =>
            a.last_name.localeCompare(b.last_name) ||
            a.first_name.localeCompare(b.first_name),
        );
      refresh.disabled = false;
      render(reopen);
    } catch {
      if (current !== revision) return;
      people = [];
      refresh.disabled = false;
      list.replaceChildren();
      count.textContent =
        "Couldn’t load the " +
        role +
        " directory. Check your staff sign-in and refresh the list.";
    }
  }
  function close() {
    ++revision;
    people = [];
    list.replaceChildren();
    refresh.disabled = false;
    return changed;
  }
  search.oninput = statusFilter.onchange = () => render();
  refresh.onclick = () => loadPeople(role);
  get("people-reset").onclick = () => {
    search.value = "";
    statusFilter.value = role === "participant" ? "pending" : "";
    render();
    search.focus();
  };
  return {
    loadPeople,
    close,
    refreshed: () => {
      changed = false;
    },
  };
})();
