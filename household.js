function householdName(p) {
  const primary = p.first_name + " " + p.last_name;
  if (p.role !== "host" || !p.spouse_first_name) return primary;
  return (
    (p.last_name === p.spouse_last_name ? p.first_name : primary) +
    " & " +
    p.spouse_first_name +
    " " +
    p.spouse_last_name
  );
}

function spouseFields(parent, profile = {}) {
  const box = document.createElement("fieldset");
  box.style.cssText =
    "min-width:0;border:1px solid #ccdcd9;border-radius:12px;padding:14px;margin:14px 0";
  box.className = "host-spouse";
  box.innerHTML = `<legend>Hosting with a spouse?</legend>
    <select aria-label="Hosting with a spouse?"><option>No</option><option>Yes</option></select>
    <div hidden>
      <p>One household, one availability response. Only names are shared with matched guests.</p>
      <label class="field">Spouse’s first name<input name="spouse_first_name" maxlength="80" required></label>
      <label class="field">Spouse’s last name<input name="spouse_last_name" maxlength="80" required></label>
      <label class="field">Spouse’s email (optional)<input name="spouse_email" type="email" maxlength="254"></label>
      <label class="field">Spouse’s phone (optional)<input name="spouse_phone" type="tel" maxlength="32"></label>
      <label><input type="checkbox" required name="spouse_share_consent"> Required · The spouse agrees to be listed and named to matched guests.</label>
      <p><label><input type="checkbox" name="spouse_email_consent"> The spouse agrees to receive hosting emails when live delivery is enabled.</label></p>
    </div>`;
  parent.append(box);
  for (const checkbox of box.querySelectorAll("input[type=checkbox]"))
    checkbox.style.cssText = "display:inline-block;width:auto;margin-right:6px";
  const select = box.querySelector("select"),
    fields = box.querySelector("div");
  const inputs = [...fields.querySelectorAll("input")];
  const email = fields.querySelector("[name=spouse_email]");
  const opt = fields.querySelector("[name=spouse_email_consent]");
  for (const field of inputs) {
    field.autocomplete = "off";
    if (field.type === "checkbox") field.checked = !!profile[field.name];
    else field.value = profile[field.name] || "";
  }
  select.value = profile.spouse_first_name ? "Yes" : "No";
  function sync() {
    fields.hidden = select.value === "No";
    for (const field of inputs) field.disabled = fields.hidden;
    email.required = opt.checked;
  }
  select.onchange = opt.onchange = sync;
  for (const field of inputs.slice(0, 2))
    field.oninput = () => {
      opt.checked = fields.querySelector(
        "[name=spouse_share_consent]",
      ).checked = false;
      sync();
    };
  email.oninput = () => {
    opt.checked = false;
    sync();
  };
  box.closest("form")?.addEventListener("reset", () => setTimeout(sync, 0));
  sync();
  return () => {
    const patch = {};
    for (const field of inputs) {
      if (!field.checkValidity()) {
        field.focus();
        if (field.name === "spouse_share_consent")
          throw Error("Confirm permission to share the spouse’s name before saving.");
        if (field === email)
          throw Error("Enter a valid spouse email or turn off hosting emails and leave it blank.");
        throw Error("Enter both spouse names.");
      }
      patch[field.name] =
        field.type === "checkbox"
          ? !fields.hidden && field.checked
          : fields.hidden
            ? null
            : field.value.trim() || null;
      if (!fields.hidden && field.required && !patch[field.name])
        throw Error("Enter both spouse names.");
    }
    if (patch.spouse_phone && patch.spouse_phone.replace(/\D/g, "").length < 7)
      throw Error("Check the spouse phone number.");
    return patch;
  };
}
