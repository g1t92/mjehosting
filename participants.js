// Staff-only onboarding, profile history and attendance.
const participantTools = (() => {
  const headers = [
    "role",
    "first_name",
    "last_name",
    "email",
    "phone",
    "neighborhood",
    "status",
    "email_consent",
    "sms_consent",
    "share_consent",
    "connection",
    "shabbat_observance",
    "kosher_kitchen",
    "spouse_name",
  ];
  const areas = ["Upper West Side", "Upper East Side"];
  const questions = ["Yes", "No", "Discuss"];
  function normalize(record) {
    const row = {};
    for (const k of headers) row[k] = (record[k] || "").trim();
    row.email = row.email.toLowerCase();
    row.status ||= "pending";
    row.neighborhood =
      { UES: areas[1], UWS: areas[0] }[row.neighborhood] || row.neighborhood;
    if (
      !["host", "guest"].includes(row.role) ||
      !["pending", "approved"].includes(row.status) ||
      !areas.includes(row.neighborhood)
    )
      throw Error("Check role, status and neighborhood.");
    if (
      !row.first_name ||
      !row.last_name ||
      !/^\S+@[^\s@]+\.[^\s@]+$/.test(row.email) ||
      row.phone.replace(/\D/g, "").length < 7
    )
      throw Error("Enter a full name, valid email and phone.");
    for (const k of ["email_consent", "sms_consent", "share_consent"]) {
      if (!/^(yes|no|true|false|1|0)?$/i.test(row[k]))
        throw Error("Use yes or no for consent.");
      row[k] = /^(yes|true|1)$/i.test(row[k]);
    }
    if (row.role === "guest" && !row.share_consent)
      throw Error("Document guest sharing consent first.");
    if (row.role === "host") {
      row.share_consent = false;
      row.spouse_name = "";
    }
    for (const k of ["shabbat_observance", "kosher_kitchen"]) {
      if (row.role === "guest") row[k] = "";
      if (row[k] && !questions.includes(row[k]))
        throw Error("Observance answers must be Yes, No or Discuss.");
    }
    for (const k of headers.slice(10)) row[k] ||= null;
    return row;
  }
  function csv(text) {
    const rows = [];
    let row = [],
      v = "",
      quoted = false;
    text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          v += '"';
          i++;
        } else if (quoted || !v) quoted = !quoted;
        else throw Error("Unexpected quote in CSV.");
      } else if (!quoted && (c === "," || c === "\n")) {
        row.push(v.trim());
        v = "";
        if (c === "\n") {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else v += c;
    }
    if (quoted || rows.length < 2 || rows.length > 501)
      throw Error("Choose a valid CSV with 1–500 participants.");
    const keys = rows.shift().map((k) => k.toLowerCase());
    if (
      new Set(keys).size !== keys.length ||
      keys.some((k) => !headers.includes(k))
    )
      throw Error("Check column names against the template.");
    const seen = new Set();
    return rows.map((values, i) => {
      try {
        if (values.length !== keys.length)
          throw Error("Wrong number of fields.");
        const p = normalize(
          Object.fromEntries(keys.map((k, j) => [k, values[j]])),
        );
        const key = p.role + p.email;
        if (seen.has(key)) throw Error("Duplicate role and email.");
        seen.add(key);
        return p;
      } catch (e) {
        throw Error("Row " + (i + 2) + " · " + e.message);
      }
    });
  }
  function intake(role) {
    const modal = el("dialog", undefined, document.body);
    modal.id = "intake";
    modal.onclose = () => modal.remove();
    const bulk = role === "csv";
    const form = el("form", undefined, modal);
    el("h2", bulk ? "Import participants" : "Add " + role, form).id =
      "intake-title";
    modal.setAttribute("aria-labelledby", "intake-title");
    el(
      "p",
      "Record only permissions the participant has given. Pre-approval skips application review. It does not grant communication consent.",
      form,
    );
    const field = (key, label, options, type = "text", required = false) => {
      const item = el("label", undefined, form);
      const input = el(options ? "select" : "input", undefined, item);
      input.name = key;
      input.required = required;
      if (options)
        for (const value of options)
          el("option", value || "Not recorded", input).value = value;
      else input.type = type;
      if (type === "checkbox") item.append(" " + label);
      else item.prepend(label);
      return input;
    };
    let file, records, readSpouse;
    if (bulk) {
      const link = el("a", "Download CSV template", form);
      link.href =
        "data:text/csv;charset=utf-8," +
        encodeURIComponent(headers.join(",") + "\r\n");
      link.download = "mje-import.csv";
      el(
        "p",
        "Use host or guest, UES or UWS, pending or approved, and yes or no for consent. Blank permissions default to no. Guest sharing consent is required. Up to 500 rows per file.",
        form,
      );
      file = field("file", "CSV file", null, "file", true);
      file.accept = ".csv";
    } else {
      for (const [k, label, type] of [
        ["first_name", "First name"],
        ["last_name", "Last name"],
        ["email", "Email", "email"],
        ["phone", "Phone", "tel"],
      ])
        field(k, label, null, type, true);
      field("neighborhood", "Neighborhood", ["", ...areas], "text", true);
      field("connection", "MJE connection (optional)");
      if (role === "host") {
        field("shabbat_observance", "Observes Shabbat", ["", ...questions]);
        readSpouse = spouseFields(form);
        field("kosher_kitchen", "Kosher kitchen", ["", ...questions]);
      } else field("spouse_name", "Spouse’s name with permission (optional)");
      field(
        "email_consent",
        "Email permission on file",
        null,
        "checkbox",
      ).value = "yes";
      field("sms_consent", "SMS permission on file", null, "checkbox").value =
        "yes";
      if (role === "guest")
        field(
          "share_consent",
          "Guest approved sharing name and phone with the matched host",
          null,
          "checkbox",
          true,
        ).value = "yes";
      field("status", "Pre-approved by MJE", null, "checkbox").value =
        "approved";
    }
    const result = el("pre", "", form);
    result.setAttribute("role", "status");
    const submit = el("button", bulk ? "Review CSV" : "Save participant", form);
    const cancel = el("button", "Cancel", form);
    cancel.type = "button";
    cancel.onclick = () => modal.close();
    form.oninput = () => {
      records = null;
      result.textContent = "";
      if (bulk) submit.textContent = "Review CSV";
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        if (bulk && !records) {
          const source = file.files[0];
          if (source.size > 2000000) throw Error("File too large.");
          const rows = csv(await source.text());
          if (source !== file.files[0]) return;
          records = rows;
          result.textContent = rows
            .map((r) =>
              [
                r.first_name,
                r.last_name,
                r.role,
                r.neighborhood,
                r.status,
              ].join(" "),
            )
            .join("\n");
          submit.textContent = "Import " + rows.length + " participants";
          return;
        }
        const body = bulk
          ? records
          : normalize({ ...Object.fromEntries(new FormData(form)), role });
        if (readSpouse) Object.assign(body, readSpouse());
        cancel.disabled = true;
        await db("mje_participants", "", "POST", body);
        modal.close();
        await load();
        status(
          (bulk ? body.length + " participants" : "Participant") +
            " added. No messages sent.",
        );
      } catch (e) {
        result.textContent = e.message.includes("409")
          ? "Duplicate role and email. No rows imported."
          : e.message;
      } finally {
        submit.disabled = cancel.disabled = false;
      }
    };
    modal.showModal();
  }
  for (const role of ["guest", "host", "csv"])
    document.getElementById("add-" + role).onclick = () => intake(role);
  async function history(query) {
    const results = [];
    for (;;) {
      const rows = await db(
        "mje_matches",
        "?select=id,shabbat,meal,guest_id,host_id,companion_id,companion_name,party_size,status,attendance,companion_attendance&order=shabbat.desc,id&" +
          query +
          "&limit=500&offset=" +
          results.length,
      );
      results.push(...rows);
      if (rows.length < 500) return results;
    }
  }
  function attendance(parent, m) {
    if (m.status !== "approved" || !m.shabbat) return;
    const day = shiftDate(m.shabbat, m.meal === "friday" ? -1 : 0);
    if (
      day >
      new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" })
    )
      return;
    const box = el("div", undefined, parent);
    box.className = "profile-tools";
    const controls = [];
    for (const key of m.party_size === 2
      ? ["attendance", "companion_attendance"]
      : ["attendance"]) {
      const label = el(
        "label",
        key === "attendance" ? "Guest attendance" : "Companion attendance",
        box,
      );
      const select = el("select", undefined, label);
      for (const [v, t] of [
        ["", "Unrecorded"],
        ["attended", "Attended"],
        ["no_show", "No-show"],
      ])
        el("option", t, select).value = v;
      select.value = m[key] || "";
      controls.push([key, select]);
    }
    const msg = el("span", "", box);
    msg.setAttribute("role", "status");
    button(box, "Save attendance", async () => {
      let query = "?id=eq." + q(m.id) + "&status=eq.approved";
      const patch = {};
      for (const [key, input] of controls) {
        query += "&" + key + "=" + (m[key] ? "eq." + m[key] : "is.null");
        patch[key] = input.value || null;
      }
      const rows = await db(
        "mje_matches",
        query,
        "PATCH",
        patch,
        "return=representation",
      );
      if (rows.length !== 1)
        throw Error("Match changed. Refresh and try again.");
      Object.assign(m, patch);
      msg.textContent = "Attendance saved.";
    });
  }
  function profile(parent, p) {
    const box = el("div", undefined, parent);
    box.className = "profile-tools";
    if (p.role === "host" && p.spouse_first_name)
      el("p", ["Co-host", p.spouse_first_name + " " + p.spouse_last_name, p.spouse_email, p.spouse_phone,
        p.spouse_email_consent ? "Hosting email permission recorded" : "No hosting email permission"].filter(Boolean).join(" · "), box);
    if (p.approved_at)
      el(
        "p",
        "Last approved · " + new Date(p.approved_at).toLocaleDateString(),
        box,
      );
    if (p.role === "host") {
      el(
        "p",
        "Observes Shabbat · " +
          (p.shabbat_observance || "Not recorded") +
          " · Kosher kitchen · " +
          (p.kosher_kitchen || "Not recorded"),
        box,
      );
      if (
        [p.shabbat_observance, p.kosher_kitchen].some((x) => x && x !== "Yes")
      )
        el("p", "Discuss with the applicant before approval.", box).className =
          "repeat-warning";
    } else if (p.spouse_name) el("p", "Spouse · " + p.spouse_name, box);
    const label = el("label", "Private staff notes", box);
    const notes = el("textarea", undefined, label);
    notes.maxLength = 4000;
    notes.value = p.staff_notes || "";
    const msg = el("span", "", box);
    msg.setAttribute("role", "status");
    button(box, "Save staff notes", async () => {
      const patch = { staff_notes: notes.value.trim() || null };
      const rows = await db(
        "mje_participants",
        "?id=eq." + q(p.id),
        "PATCH",
        patch,
        "return=representation",
      );
      if (rows.length !== 1) throw Error("Refresh the directory.");
      p.staff_notes = patch.staff_notes;
      msg.textContent = "Notes saved.";
    });
    const list = el("div", undefined, box);
    button(box, "View match history", async () => {
      const [rows, people] = await Promise.all([
        history(
          "or=(host_id.eq." +
            p.id +
            ",guest_id.eq." +
            p.id +
            ",companion_id.eq." +
            p.id +
            ")",
        ),
        listParticipants(),
      ]);
      const names = new Map(people.map((x) => [x.id, name(x)]));
      list.replaceChildren();
      const active = rows.filter((x) => x.status === "approved");
      const outcomes = active.flatMap((x) =>
        p.role === "host"
          ? [x.attendance, x.companion_attendance]
          : [x.companion_id === p.id ? x.companion_attendance : x.attendance],
      );
      const distinctMeals = new Set(active.map((m) => m.shabbat + "/" + m.meal))
        .size;
      if (p.role === "host")
        el("p", distinctMeals + " distinct meals with approved guests", list);
      el(
        "p",
        active.length +
          " approved matches · " +
          outcomes.filter((x) => x === "attended").length +
          (p.role === "host" ? " guest visits" : " attended") +
          " · " +
          outcomes.filter((x) => x === "no_show").length +
          " no-shows · " +
          rows.filter((x) => x.status === "cancelled").length +
          " cancelled",
        list,
      );
      const ul = el("ul", undefined, list);
      for (const m of rows) {
        const counterpart =
          names.get(p.role === "host" ? m.guest_id : m.host_id) || "Unknown";
        const li = el(
          "li",
          shiftDate(m.shabbat, m.meal === "friday" ? -1 : 0) +
            " · " +
            (m.meal === "friday" ? "Dinner" : "Lunch") +
            " · " +
            counterpart +
            (m.companion_name ? " · Companion: " + m.companion_name : "") +
            " · " +
            m.party_size +
            " seat(s) · " +
            (m.status === "suggested" ? "pending" : m.status),
          ul,
        );
        attendance(li, m);
      }
    });
  }
  return { profile, history, attendance, csv };
})();
