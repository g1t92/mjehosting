// Only directory profiles expose participant administration.
function userEditor(parent, p, afterChange) {
  const wrap = el("div", undefined, parent);
  wrap.className = "user-tools";
  const toggle = el("button", "Edit user", wrap);
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  const actions = el("div", undefined, wrap);
  actions.className = "user-actions";
  actions.hidden = true;
  const close = () => {
    actions.hidden = true;
    actions.replaceChildren();
    toggle.textContent = "Edit user";
    toggle.setAttribute("aria-expanded", "false");
  };
  parent.closest("details").addEventListener("toggle", (event) => {
    if (!event.target.open) close();
  });
  toggle.onclick = () => {
    if (!actions.hidden) return close();
    actions.hidden = false;
    toggle.textContent = "Done editing";
    toggle.setAttribute("aria-expanded", "true");
    const control = (text, task, danger = false) => {
      const b = el("button", text, actions);
      b.type = "button";
      if (danger) b.className = "danger";
      b.onclick = async () => {
        if (toggle.disabled) return;
        actions.querySelector("[role=alert]")?.remove();
        const controls = wrap.querySelectorAll("button");
        controls.forEach((item) => (item.disabled = true));
        try {
          const saved = await task();
          if (saved) await afterChange(saved);
        } catch (err) {
          el("p", err.message, actions).setAttribute("role", "alert");
        } finally {
          controls.forEach((item) => (item.disabled = false));
        }
      };
    };
    async function patch(values) {
      const result = await db(
        "mje_participants",
        "?id=eq." + q(p.id) + "&status=eq." + q(p.status) + "&select=id,status",
        "PATCH",
        values,
        "return=representation",
      );
      if (
        result?.length !== 1 ||
        result[0].status !== (values.status || p.status)
      )
        throw Error(
          "Could not confirm the change. Refresh this directory before trying again.",
        );
      return values.status || "updated";
    }
    const panel = el("div", undefined, actions);
    panel.style.cssText = "flex:1 0 100%;min-width:0";
    let readSpouse;
    if (p.role === "host") {
      readSpouse = spouseFields(panel, p);
    } else {
      const label = el("label", "Spouse’s full name (with permission)", panel);
      const input = el("input", undefined, label);
      input.name = "spouse_name";
      input.maxLength = 100;
      input.value = p.spouse_name || "";
      el("p", "Clear to remove. Weekly requests and existing matches stay unchanged.", panel);
      readSpouse = () => ({ spouse_name: input.value.trim() || null });
    }
    const save = el("button", "Save spouse details", panel);
    save.type = "button";
    const notice = el("div", "", panel);
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    panel.oninput = () => notice.textContent = "";
    save.onclick = async () => {
      if (save.disabled) return;
      let controls = [];
      try {
        notice.style.color = "";
        const values = readSpouse();
        const keys = Object.keys(values);
        if (keys.every(k => (p[k] ?? null) === values[k])) {
          notice.textContent = "No changes to save.";
          return;
        }
        controls = [...wrap.querySelectorAll("button:enabled,input:enabled,select:enabled")];
        controls.forEach(c => c.disabled = true);
        notice.textContent = "Saving spouse details…";
        const rows = await db("mje_participants",
          "?id=eq." + q(p.id) + "&status=eq." + q(p.status) + "&select=id," + keys.join(","),
          "PATCH", values, "return=representation");
        if (rows?.length !== 1 || rows[0].id !== p.id ||
            keys.some(k => rows[0][k] !== values[k]))
          throw Error("Couldn’t verify the save. Refresh the directory and check this profile.");
        Object.assign(p, values);
        await afterChange("spouse");
      } catch (err) {
        notice.style.color = "#942c2c";
        notice.textContent = /40[13]/.test(err.message) ? "Check your staff sign-in and try again." : err.message;
        notice.scrollIntoView({block:"nearest"});
      } finally {
        controls.forEach(c => c.disabled = false);
      }
    };
    control("Edit details", async () => {
      const fields = {
        first_name: "First name",
        last_name: "Last name",
        email: "Email",
        phone: "Phone",
        neighborhood: "Neighborhood",
      };
      const values = {};
      for (const [key, label] of Object.entries(fields)) {
        const input = prompt(label, p[key]);
        if (input === null) return false;
        if(key==="neighborhood" && input.trim()!==p[key] && !["Upper East Side","Upper West Side"].includes(input.trim())) throw Error("Use Upper East Side or Upper West Side.");
        if (!input.trim()) throw Error("Fields cannot be empty.");
        if (input.trim() !== p[key]) values[key] = input.trim();
      }
      return Object.keys(values).length > 0 && patch(values);
    });
    for (const [state, label] of Object.entries({
      approved: "Approve",
      pending: "Return to pending",
      rejected: "Reject",
    })) {
      if (state === p.status) continue;
      control(label, () => {
        if (
          p.status === "approved" &&
          !confirm(
            label +
              " for " +
              name(p) +
              "? This cancels active matches and revokes weekly links.",
          )
        )
          return false;
        return patch({ status: state });
      });
    }
    control(
      "Deactivate",
      () =>
        confirm(
          "Deactivate " + name(p) + " and cancel their active matches?",
        ) &&
        patch({ status: "rejected", email_consent: false, sms_consent: false }),
      true,
    );
    control(
      "Delete permanently",
      async () => {
        if (
          !confirm(
            "Permanently delete " +
              name(p) +
              "? This removes their registration, weekly responses, invitations, matches and communication history. This cannot be undone.",
          )
        )
          return false;
        const deleted = await db(
          "rpc/mje_delete_participant",
          "",
          "POST",
          { p_id: p.id },
          "return=representation",
        );
        if (deleted !== true)
          throw Error("Deletion was not confirmed. Refresh the directory.");
        return "deleted";
      },
      true,
    );
  };
}
