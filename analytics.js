const analyticsView = (() => {
  const meals = ["friday", "lunch"];
  const titles = ["Friday dinner", "Shabbat lunch"];
  const rate = (n, d) => (d ? +((100 * n) / d).toFixed(1) : null);
  const percent = (v) => (v == null ? "—" : v + "%");
  const blank = () => ({
    requests: 0,
    seats: 0,
    approved: 0,
    filled: 0,
    attended: 0,
    noShows: 0,
    pending: 0,
    cancelled: 0,
    invited: 0,
    replied: 0,
  });
  const finish = (r) => ({
    ...r,
    fulfillment: rate(r.filled, r.requests),
    utilization: rate(r.filled, r.seats),
    unfilled: r.requests - r.filled,
    unused: r.seats - r.filled,
    response: rate(r.replied, r.invited),
  });
  const sum = (rows) => {
    const total = blank();
    for (const row of rows)
      for (const k of Object.keys(total)) total[k] += row[k];
    return finish(total);
  };
  const localDay = (timestamp) =>
    new Date(timestamp).toLocaleDateString("sv-SE", {
      timeZone: "America/New_York",
    });
  function range(preset, anchor) {
    const year = +anchor.slice(0, 4),
      month = +anchor.slice(5, 7) - 1;
    const start = (m) =>
      new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
    if (preset === "week") return [anchor, anchor];
    if (preset === "4" || preset === "12")
      return [shiftDate(anchor, -7 * (+preset - 1)), anchor];
    if (preset === "all") return ["0001-01-01", "9999-12-31"];
    const span = { month: 1, quarter: 3, year: 12 }[preset],
      first = Math.floor(month / span) * span;
    return [start(first), shiftDate(start(first + span), -1)];
  }
  function compute(
    { people, weeks, responses, matches, invites },
    from,
    to,
    registrationEnd = to,
  ) {
    const included = (d) => d >= from && d <= to;
    const byId = new Map(people.map((p) => [p.id, p]));
    const timeline = new Map(),
      areas = new Map(),
      reserved = new Set();
    const details = meals.map(blank);
    const prior = new Set(),
      served = new Map(),
      missed = new Map(),
      offered = new Set(),
      olderHosts = new Set();
    const addWeek = (sat) => {
      const day = shiftDate(sat, -1);
      if (!included(day)) return;
      if (!timeline.has(day))
        timeline.set(day, { day, friday: 0, lunch: 0, ...blank() });
      return timeline.get(day);
    };
    for (const w of weeks) addWeek(w.shabbat);
    const area = (id) => {
      const key = byId.get(id)?.neighborhood || "Unspecified";
      if (!areas.has(key))
        areas.set(key, {
          name: key,
          requests: 0,
          seats: 0,
          served: 0,
          filled: 0,
        });
      return areas.get(key);
    };
    const key = (date, id, meal) => [date, id, meal].join("/");
    for (const m of matches) {
      if (m.status === "approved" && shiftDate(m.shabbat, -1) < from) {
        prior.add(m.guest_id);
        if (m.companion_id) prior.add(m.companion_id);
        prior.add(m.host_id);
      }
      const row = addWeek(m.shabbat);
      if (!row) continue;
      const kind = m.status === "suggested" ? "pending" : m.status;
      row[kind]++;
      details[meals.indexOf(m.meal)][kind]++;
      if (kind === "cancelled") continue;
      reserved.add(key(m.shabbat, m.guest_id, m.meal));
      if (kind !== "approved") continue;
      row[m.meal]++;
      const size = m.party_size || 1;
      for (const bucket of [row, details[meals.indexOf(m.meal)]]) {
        bucket.filled += size;
        for (const status of [m.attendance, m.companion_attendance]) {
          if (status === "attended") bucket.attended++;
          if (status === "no_show") bucket.noShows++;
        }
      }
      area(m.guest_id).served += size;
      area(m.host_id).filled += size;
      for (const id of [m.guest_id, m.host_id, m.companion_id].filter(Boolean))
        served.set(id, (served.get(id) || 0) + 1);
    }
    const answers = new Set();
    for (const r of responses) {
      const id = r.participant_id,
        p = byId.get(id);
      if (!p) continue;
      const isHost = p.role === "host";
      if (
        isHost &&
        shiftDate(r.shabbat, -1) < from &&
        (r.friday_seats || r.lunch_seats)
      )
        olderHosts.add(id);
      const row = addWeek(r.shabbat);
      if (!row) continue;
      answers.add(key(r.shabbat, id, ""));
      meals.forEach((meal, i) => {
        const n = r[meal + "_seats"];
        if (!n) return;
        const field = isHost ? "seats" : "requests";
        row[field] += n;
        details[i][field] += n;
        area(id)[field] += n;
        if (isHost) offered.add(id);
        else if (!reserved.has(key(r.shabbat, id, meal))) {
          if (!missed.has(id)) missed.set(id, new Set());
          missed.get(id).add(r.shabbat);
        }
      });
    }
    const seen = new Set();
    for (const i of invites) {
      const row = addWeek(i.shabbat),
        k = key(i.shabbat, i.participant_id, "");
      if (!row || seen.has(k)) continue;
      seen.add(k);
      row.invited++;
      if (answers.has(k)) row.replied++;
    }
    const weekly = [...timeline.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map(finish);
    const total = sum(weekly);
    const registration = people.map((p) => ({
      ...p,
      date: localDay(p.created_at),
    }));
    const participation = ["guest", "host"].map((role) => {
      const group = registration.filter((p) => p.role === role);
      const active = group.filter((p) => served.has(p.id));
      for (const week of weekly) {
        week[role] = group.filter(
          (p) => p.date <= shiftDate(week.day, 6),
        ).length;
      }
      return {
        role,
        unique: active.length,
        first: active.filter((p) => !prior.has(p.id)).length,
        returning: active.filter((p) => prior.has(p.id)).length,
        repeat: active.filter((p) => served.get(p.id) > 1).length,
        average: active.length
          ? +(
              active.reduce((n, p) => n + served.get(p.id), 0) / active.length
            ).toFixed(2)
          : null,
        registrations: group.filter(
          (p) => p.date >= from && p.date <= registrationEnd,
        ).length,
      };
    });
    const inactive = people.filter(
      (p) =>
        p.status === "approved" && olderHosts.has(p.id) && !offered.has(p.id),
    );
    const unmatched = people.filter((p) => missed.get(p.id)?.size >= 2);
    return {
      weekly,
      total,
      details: details.map(finish),
      areas: [...areas.values()].sort((a, b) => b.requests - a.requests),
      participation,
      inactive,
      unmatched,
    };
  }
  const columns = [
    "Shabbat starts",
    "Requests",
    "Fulfilled",
    "Fulfillment",
    "Seats offered",
    "Seats filled",
    "Utilization",
    "Approved matches",
    "Pending",
    "Cancelled",
    "Unfulfilled",
    "Unused seats",
    "Invited",
    "Replies",
    "Response rate",
    "Seats attended",
    "No-shows",
    "Unrecorded",
  ];
  const cells = (label, r) => [
    label,
    r.requests,
    r.filled,
    percent(r.fulfillment),
    r.seats,
    r.filled,
    percent(r.utilization),
    r.approved,
    r.pending,
    r.cancelled,
    r.unfilled,
    r.unused,
    r.invited,
    r.replied,
    percent(r.response),
    r.attended,
    r.noShows,
    r.filled - r.attended - r.noShows,
  ];
  function weeklyRows(report) {
    return [
      ...report.weekly.map((w) => cells(w.day, w)),
      cells("Total", report.total),
    ];
  }
  async function all(table, fields, order, filter = "") {
    const rows = [];
    for (;;) {
      const page = await db(
        "mje_" + table,
        "?select=" +
          fields +
          "&order=" +
          order +
          "&limit=500&offset=" +
          rows.length +
          filter,
      );
      if (!page.length) return rows;
      rows.push(...page);
      if (page.length < 500) return rows;
    }
  }
  async function read() {
    if (!(await staff())) throw Error();
    const [people, weeks, responses, matches, invites] = await Promise.all([
      all(
        "participants",
        "id,first_name,last_name,role,status,neighborhood,created_at",
        "id",
      ),
      all("weeks", "shabbat", "shabbat"),
      all(
        "responses",
        "shabbat,participant_id,friday_seats,lunch_seats",
        "shabbat,participant_id",
      ),
      all(
        "matches",
        "shabbat,host_id,guest_id,meal,status,party_size,companion_id,attendance,companion_attendance",
        "id",
      ),
      all(
        "communications",
        "shabbat,participant_id",
        "id",
        "&status=eq.sent&campaign=in.(host_sunday,guest_sunday)&shabbat=not.is.null",
      ),
    ]);
    return { people, weeks, responses, matches, invites };
  }
  function table(parent, headers, rows) {
    const wrap = el("div", undefined, parent);
    wrap.className = "report-table";
    wrap.tabIndex = 0;
    const t = el("table", undefined, wrap),
      head = el("tr", undefined, el("thead", undefined, t));
    for (const h of headers) el("th", h, head).scope = "col";
    const body = el("tbody", undefined, t);
    for (const row of rows) {
      const tr = el("tr", undefined, body);
      row.forEach((v, i) => el(i ? "td" : "th", v ?? "—", tr));
    }
  }
  function chart(parent, weeks) {
    const views = [
      [
        "Demand and capacity",
        ["requests", "Guest requests"],
        ["seats", "Offered seats"],
      ],
      ["Rates", ["fulfillment", "Fulfillment"], ["utilization", "Utilization"]],
      ["Approved matches", ["approved", "Approved matches"]],
      [
        "Registered participants",
        ["guest", "Registered guests"],
        ["host", "Registered hosts"],
      ],
      ["Invitation response", ["response", "Response rate"]],
      ["Approved matches by meal", ["friday", titles[0]], ["lunch", titles[1]]],
    ];
    const select = el("select", undefined, parent);
    select.setAttribute("aria-label", "Trend metric");
    views.forEach(([title], i) => (el("option", title, select).value = i));
    const chart = el("div", undefined, parent);
    const draw = () => {
      chart.replaceChildren();
      const [, ...series] = views[select.value],
        rates = ["1", "4"].includes(select.value);
      const max = rates
        ? 100
        : weeks.reduce((n, w) => Math.max(n, ...series.map(([k]) => w[k])), 1);
      const legend = el("div", undefined, chart);
      legend.className = "legend";
      series.forEach(([, label]) => el("span", label, legend));
      if (select.value === "3")
        el(
          "small",
          "Cumulative registrations through Thursday after each Friday, using retained records.",
          chart,
        );
      const plot = el("div", undefined, chart);
      plot.className = "plot";
      plot.tabIndex = 0;
      for (const w of weeks) {
        const line = el("div", undefined, plot);
        line.className = "bar-row";
        el("span", w.day, line);
        const bars = el("div", undefined, line);
        for (const [key, label] of series) {
          const bar = el("div", undefined, bars);
          const amount = rates ? percent(w[key]) : w[key];
          bar.title = label + " · " + amount;
          el("i", undefined, bar).style.width =
            Math.min(100, (100 * w[key]) / max) + "%";
          el("span", amount, bar).setAttribute("aria-label", bar.title);
        }
      }
    };
    select.onchange = draw;
    draw();
  }
  function render(out, report, period) {
    const { total: t, weekly, areas, participation, details } = report;
    const block = (title) => {
      const b = el("section", undefined, out);
      b.className = "report-card";
      el("h3", title, b);
      return b;
    };
    const top = el("div", undefined, out);
    top.className = "report-top";
    el("strong", period + " · " + weekly.length + " recorded weeks", top);
    const actions = el("div", undefined, top);
    el("button", "Download CSV", actions).onclick = () => {
      const csv = [columns, ...weeklyRows(report)]
        .map((row) => row.map((v) => (v === "—" ? "" : v)).join(","))
        .join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      a.download =
        "mje-weekly-" +
        (weekly[0]?.day || "empty") +
        "-to-" +
        (weekly.at(-1)?.day || "empty") +
        ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    };
    el("button", "Print report", actions).onclick = () => window.print();
    if (!weekly.length)
      el(
        "p",
        "No Shabbat records in this period. Try a wider date range.",
        out,
      );
    const cards = el("div", undefined, out);
    cards.className = "report-grid";
    for (const p of participation) {
      const guest = p.role === "guest";
      const panel = el("section", undefined, cards);
      panel.className = "role-report " + p.role;
      const heading = el("h3", guest ? "Guests" : "Hosts", panel);
      heading.id = "report-" + p.role;
      panel.setAttribute("aria-labelledby", heading.id);
      const metric = el("div", undefined, panel);
      metric.className = "role-metric";
      el("strong", percent(guest ? t.fulfillment : t.utilization), metric);
      el("span", guest ? "Request fulfillment" : "Seat utilization", metric);
      const counts = el("dl", undefined, panel);
      const fields = guest
        ? [
            ["Requested", t.requests],
            ["Fulfilled", t.filled],
            ["Unfulfilled", t.unfilled],
          ]
        : [
            ["Offered", t.seats],
            ["Filled", t.filled],
            ["Unused", t.unused],
          ];
      for (const [label, count] of fields) {
        const item = el("div", undefined, counts);
        el("dt", label, item);
        el("dd", count, item);
      }
      table(
        panel,
        [
          "Meal",
          guest ? "Requests" : "Seats",
          guest ? "Fulfilled" : "Filled",
          "Rate",
        ],
        details.map((row, i) => [
          titles[i],
          guest ? row.requests : row.seats,
          row.filled,
          percent(guest ? row.fulfillment : row.utilization),
        ]),
      );
      el("h4", guest ? "Guest participation" : "Host participation", panel);
      for (const [title, n] of [
        ["New registrations", p.registrations],
        [guest ? "Unique guests matched" : "Unique hosts matched", p.unique],
        ["First time", p.first],
        ["Returning", p.returning],
        ["Two or more matches", p.repeat],
        [guest ? "Matches per guest" : "Matches per host", p.average ?? "—"],
      ]) {
        const line = el("div", undefined, panel);
        line.className = "role-count";
        el("span", title, line);
        el("b", n, line);
      }
      const list = guest ? report.unmatched : report.inactive;
      const follow = el("details", undefined, panel);
      follow.className = "private-list";
      el(
        "summary",
        (guest ? "Repeatedly unmatched guests" : "Inactive hosts") +
          " (" +
          list.length +
          ")",
        follow,
      );
      el(
        "p",
        guest
          ? "Guests with unreserved requests in at least two weeks."
          : "Previously active hosts with no seats offered this period.",
        follow,
      );
      if (list.length)
        el(
          "p",
          list
            .map((person) => person.first_name + " " + person.last_name)
            .join(", "),
          follow,
        );
    }
    el(
      "p",
      "Only approved matches count as fulfilled or filled. Pending reservations remain in both gaps. A two-person match fills two seats.",
      out,
    );
    el(
      "small",
      "First-time participants had no earlier approved matches. Returning participants matched before the period. Unique counts and averages use linked accounts. Spouses without profiles count toward seats only.",
      out,
    );
    el("h3", "Program overview", out).className = "program-heading";
    const overview = el("div", undefined, out);
    overview.className = "report-grid overview";
    for (const [label, value, note] of [
      [
        "Approved matches",
        t.approved,
        t.pending + " pending · " + t.cancelled + " cancelled",
      ],
      [
        "Invitation response",
        percent(t.response),
        t.invited
          ? t.replied + " replies from " + t.invited + " invitations"
          : "No recorded sent invitations",
      ],
    ]) {
      const card = el("div", undefined, overview);
      el("span", label, card);
      el("strong", value, card);
      el("small", note, card);
    }
    const attendance = block("Attendance");
    el(
      "p",
      t.attended +
        " guest visits · " +
        t.noShows +
        " no-shows · " +
        (t.filled - t.attended - t.noShows) +
        " unrecorded seats",
      attendance,
    );
    el(
      "small",
      "Each person counts once per meal. Unrecorded seats include upcoming meals. Attendance rates exclude unrecorded outcomes.",
      attendance,
    );
    table(
      attendance,
      ["Meal", "Matched seats", "Attended", "No-shows", "Attendance rate"],
      details.map((r, i) => [
        titles[i],
        r.filled,
        r.attended,
        r.noShows,
        percent(rate(r.attended, r.attended + r.noShows)),
      ]),
    );
    if (weekly.length) chart(block("Weekly trends"), weekly);
    const geo = block("Neighborhoods");
    el(
      "small",
      "Demand follows the guest’s current neighborhood. Seats follow the host’s. Matches can cross neighborhoods.",
      geo,
    );
    if (areas.length) {
      const grid = el("div", undefined, geo);
      grid.className = "report-grid neighborhoods";
      for (const role of ["guest", "host"]) {
        const guest = role === "guest";
        const panel = el("section", undefined, grid);
        panel.className = "role-report " + role;
        const heading = el(
          "h4",
          guest ? "Guest requests" : "Host seats",
          panel,
        );
        heading.id = "neighborhood-" + role;
        panel.setAttribute("aria-labelledby", heading.id);
        const labels = guest
          ? ["Requests", "Fulfilled", "Unfulfilled"]
          : ["Offered", "Filled", "Unused"];
        for (const area of areas) {
          const row = el("div", undefined, panel);
          el("h5", area.name, row);
          const counts = el("dl", undefined, row);
          const total = guest ? area.requests : area.seats;
          const filled = guest ? area.served : area.filled;
          [total, filled, total - filled].forEach((value, i) => {
            const item = el("div", undefined, counts);
            el("dt", labels[i], item);
            el("dd", value, item);
          });
        }
      }
    } else el("p", "No requests or offers recorded.", geo);
    const breakdown = block("Weekly report");
    table(breakdown, columns, weeklyRows(report));
    el(
      "p",
      "Each meal counts once. Rates use period totals. A dash means no denominator. Replies include declines and count once per person per week with a recorded sent Sunday invitation. Test emails are excluded. Reports reflect current saved records, including any pilot data.",
      breakdown,
    );
  }
  let revision = 0;
  async function open(root, selected) {
    const current = ++revision;
    root.innerHTML = `<h2>Analytics</h2><form class="report-controls">
      <label>Period<select name="period">
      <option value="week">Single Shabbat</option><option value="4" selected>Last 4 weeks</option><option value="12">Last 12 weeks</option>
      <option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option>
      <option value="custom">Custom dates</option><option value="all">All time</option></select></label>
      <label>Friday of Shabbat<input type="date" name="anchor" min="1900-01-05" step="7" required></label>
      <label hidden>From<input type="date" name="start" required></label>
      <label hidden>Through<input type="date" name="end" required></label>
      <button>Refresh data</button></form><div class="results"></div>`;
    root.focus();
    const form = root.querySelector("form"),
      out = root.querySelector(".results");
    const { period, anchor, start, end } = form.elements;
    anchor.value =
      selected && new Date(selected + "T00:00:00Z").getUTCDay() === 5
        ? selected
        : nextFriday();
    [start.value, end.value] = range("4", anchor.value);
    let data,
      requestId = 0;
    const update = () => {
      const custom = period.value === "custom";
      for (const input of [anchor, start, end]) {
        input.disabled = input.parentElement.hidden =
          input === anchor ? custom || period.value === "all" : !custom;
      }
      if (!data) return;
      out.replaceChildren();
      if (!form.checkValidity()) {
        out.textContent =
          "Choose valid dates. The Shabbat date must be a Friday.";
        return;
      }
      const [from, to] = custom
        ? [start.value, end.value]
        : range(period.value, anchor.value);
      if (from > to) {
        out.textContent = "Choose an end date on or after the start date.";
        return;
      }
      const rolling = ["week", "4", "12"].includes(period.value);
      render(
        out,
        compute(data, from, to, rolling ? shiftDate(to, 6) : to),
        period.value === "all"
          ? "All time"
          : from === to
            ? from
            : from + " – " + to,
      );
      if (rolling)
        el(
          "small",
          "Shabbat dates are Fridays. Registration counts include the week through " +
            shiftDate(to, 6) +
            ".",
          out,
        );
    };
    async function refresh() {
      const id = ++requestId;
      data = null;
      out.textContent = "Loading weekly records…";
      try {
        const snapshot = await read();
        if (current !== revision || id !== requestId || root.hidden) return;
        data = snapshot;
        update();
      } catch {
        if (id === requestId)
          out.textContent =
            "Could not load analytics. Check your staff login and refresh.";
      }
    }
    form.onchange = update;
    form.onsubmit = (e) => {
      e.preventDefault();
      refresh();
    };
    update();
    await refresh();
  }
  return { open, compute, range, weeklyRows };
})();
