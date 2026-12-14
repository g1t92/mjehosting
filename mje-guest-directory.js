// The staff directory and the dashboard use the same registration records.
// Page with a stable tie-breaker so older registrations remain accessible.
async function listParticipants(guestsOnly = false) {
  const filter = guestsOnly ? "&role=eq.guest" : "";
  const rows = [];
  const limit = 500;
  for (;;) {
    const batch = await db(
      "mje_participants",
      "?select=*&order=created_at.desc,id.asc" +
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

const guestDirectory = (() => {
  const get = (id) => document.getElementById(id);
  const search = get("guest-search"),
    statusFilter = get("guest-status");
  const list = get("guest-list"),
    count = get("guest-count"),
    refresh = get("guest-refresh");
  const states = {
    approved: "Approved",
    pending: "Pending vetting",
    rejected: "Rejected or deactivated",
  };
  const dates = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
  });
  let guests = [],
    revision = 0,
    selected = null;

  function addGuest(p) {
    const details = el("details", undefined, list);
    const summary = el("summary", undefined, details);
    el("strong", name(p), summary);
    el("span", p.email, summary).className = "muted";
    el("span", p.neighborhood, summary).className = "muted";
    el("span", states[p.status], summary).className = "tag " + p.status;
    const info = el("div", undefined, details);
    info.className = "guest-info";
    el("p", "Phone · " + p.phone, info);
    if (p.created_at)
      el("p", "Registered · " + dates.format(new Date(p.created_at)), info);
    if (p.connection) el("p", "MJE connection · " + p.connection, info);
    const consents = [
      [p.email_consent, "email"],
      [p.sms_consent, "texts"],
      [p.share_consent, "sharing contact details with a matched host"],
    ]
      .filter(([allowed]) => allowed)
      .map(([, label]) => label);
    el("p", "Consent on file · " + (consents.join(", ") || "None"), info);
    const manage = el("button", "Manage guest", info);
    manage.type = "button";
    manage.onclick = () => {
      selected = p.id;
      location.hash = p.status === "approved" ? "guests" : p.status;
    };
  }

  function render() {
    if (refresh.disabled) return;
    const query = search.value.trim().toLowerCase();
    const phone = /^[+()\s.\d-]+$/.test(query) ? query.replace(/\D/g, "") : "";
    const filtered = guests.filter((p) => {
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
      guests.length +
      " guest" +
      (guests.length === 1 ? "" : "s");
    list.replaceChildren();
    if (!filtered.length)
      el(
        "div",
        guests.length
          ? "No guests match these filters."
          : "No guest registrations yet.",
        list,
      ).className = "empty";
    filtered.forEach(addGuest);
  }

  async function loadGuests() {
    const current = ++revision;
    list.replaceChildren();
    guests = [];
    count.textContent = "Loading guests…";
    refresh.disabled = true;
    try {
      if (!(await staff())) throw Error();
      const records = await listParticipants(true);
      if (current !== revision) return;
      guests = records
        .filter((p) => p.role === "guest")
        .sort(
          (a, b) =>
            a.last_name.localeCompare(b.last_name) ||
            a.first_name.localeCompare(b.first_name),
        );
      refresh.disabled = false;
      render();
    } catch {
      if (current !== revision) return;
      guests = [];
      refresh.disabled = false;
      list.replaceChildren();
      count.textContent =
        "Couldn’t load the guest directory. Check your staff sign-in and refresh the list.";
    }
  }
  function close() {
    ++revision;
    guests = [];
    list.replaceChildren();
    refresh.disabled = false;
    const id = selected;
    selected = null;
    return id;
  }
  search.oninput = statusFilter.onchange = render;
  refresh.onclick = loadGuests;
  get("guest-reset").onclick = () => {
    search.value = statusFilter.value = "";
    render();
    search.focus();
  };
  return { loadGuests, close };
})();
