// AuraMenu Emails: pick clients, set each client's email language, write the message
// (TR/EN/AR/FR versions), preview it with Chef Buddy and send — each client gets their own language.
(() => {
  const VIEW_ID = "menumail";
  const VIEW_LABEL = "AuraMenu Emails";
  const API = "/api/admin/auramenu-mail";
  const LANG_NAMES = { tr: "Türkçe", en: "English", ar: "العربية", fr: "Français" };
  const FIELDS = [
    ["subject", "Subject", "input"], ["preheader", "Preview text (shown next to the subject)", "input"],
    ["headline", "Headline", "input"], ["body", "Message", "textarea"],
    ["coupon", "Discount code (optional)", "input"], ["expiry", "Valid until (optional)", "input"],
    ["ctaLabel", "Button text", "input"], ["ctaUrl", "Button link (https://…)", "input"],
    ["imageUrl", "Extra picture link (optional, https://…)", "input"],
  ];
  const SKIP_REASON = { no_email: "no email address", unsubscribed: "unsubscribed", duplicate_email: "same email as another client", not_found: "not found" };

  if (!Array.isArray(NAV) || NAV.some(([id]) => id === VIEW_ID)) return;
  const auraMenuIndex = NAV.findIndex(([id]) => id === "auramenu");
  NAV.splice(auraMenuIndex >= 0 ? auraMenuIndex + 1 : 1, 0, [VIEW_ID, VIEW_LABEL]);
  if (typeof SUB_NAV !== "undefined" && Array.isArray(SUB_NAV.requests) && !SUB_NAV.requests.includes(VIEW_ID)) SUB_NAV.requests.push(VIEW_ID);

  const style = document.createElement("style");
  style.textContent = `
    .mm-toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
    .mm-toolbar input[type=search]{flex:1;min-width:200px;max-width:340px}
    .mm-toolbar select{width:auto}
    .mm-table td{vertical-align:middle}
    .mm-table input[type=checkbox]{width:18px;height:18px}
    .mm-name{display:grid;gap:2px}.mm-name small{color:var(--muted)}
    .mm-lang{min-width:120px}
    .mm-compose{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}
    .mm-templates{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
    .mm-chip{border:1px solid var(--line,#ddd);background:transparent;border-radius:999px;padding:8px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;color:inherit}
    .mm-chip.active{background:#6B1E2E;border-color:#6B1E2E;color:#FBF5EA}
    .mm-tabs{display:flex;gap:6px;margin:4px 0 12px;flex-wrap:wrap}
    .mm-tab{border:1px solid var(--line,#ddd);background:transparent;border-radius:10px;padding:7px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;color:inherit}
    .mm-tab.active{border-color:#C7841A;box-shadow:inset 0 -3px 0 #E8A317}
    .mm-tab .n{opacity:.6;font-weight:500;margin-inline-start:4px}
    .mm-fields{display:grid;gap:10px}.mm-fields label{display:grid;gap:5px;font-size:12px;font-weight:700}
    .mm-fields textarea{min-height:130px;resize:vertical}
    .mm-fields .pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .mm-hint{font-size:12px;color:var(--muted);line-height:1.5;margin:8px 0 0}
    .mm-hint code{font-size:11px}
    .mm-preview{border:1px solid var(--line,#ddd);border-radius:14px;overflow:hidden;background:#F3EADB}
    .mm-preview-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:var(--surface-2,#f6f6f6);font-size:12px}
    .mm-preview-head strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mm-preview iframe{display:block;width:100%;height:720px;border:0;background:#F3EADB}
    .mm-send{display:grid;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--line,#e5e5e5)}
    .mm-send-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    .mm-send-row input{flex:1;min-width:200px}
    .mm-big{background:#6B1E2E!important;border-color:#6B1E2E!important;color:#FBF5EA!important;min-height:48px;font-size:15px}
    .mm-result{padding:12px 14px;border-radius:12px;font-size:13px;line-height:1.6}
    .mm-result.ok{background:#eef8ea;color:#2f6b3a}.mm-result.err{background:#fff1ee;color:#9b2c1c}
    .mm-mascots{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12px;margin-bottom:10px}
    .mm-mascots img{width:54px;height:auto;border-radius:10px;border:2px solid transparent;cursor:pointer;background:#FBF5EA}
    .mm-mascots img.active{border-color:#E8A317}
    @media(max-width:1000px){.mm-compose{grid-template-columns:1fr}.mm-preview iframe{height:600px}}
    @media(max-width:620px){.mm-fields .pair{grid-template-columns:1fr}}
  `;
  document.head.appendChild(style);

  const ui = { data: null, selected: new Set(), template: "promo", mascot: "", tab: "tr", content: {}, search: "", langFilter: "", statusFilter: "", previewTimer: 0 };

  function copyDefaults(templateId) {
    const template = ui.data.templates.find(t => t.id === templateId);
    ui.content = JSON.parse(JSON.stringify(template.defaults));
    ui.mascot = template.mascot;
  }

  function visibleClients() {
    const q = ui.search.trim().toLowerCase();
    return ui.data.clients.filter(c =>
      (!ui.langFilter || c.lang === ui.langFilter) &&
      (!ui.statusFilter || (ui.statusFilter === "active" ? c.status === "approved" && c.paymentStatus === "paid" : !(c.status === "approved" && c.paymentStatus === "paid"))) &&
      (!q || [c.businessName, c.contactName, c.email, c.slug].join(" ").toLowerCase().includes(q)));
  }
  const sendable = c => c.hasEmail && !c.unsubscribed;

  function fmtDate(value) {
    if (!value) return "—";
    const d = new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z"));
    return isNaN(d) ? esc(value) : d.toLocaleDateString("tr-TR", { day: "2-digit", month: "short", year: "numeric" });
  }

  function selectedByLang() {
    const counts = {};
    for (const c of ui.data.clients) if (ui.selected.has(c.id) && sendable(c)) counts[c.lang] = (counts[c.lang] || 0) + 1;
    return counts;
  }

  /* --------------------------------------------------------------- render */
  function render() {
    const d = ui.data, clients = d.clients;
    const reachable = clients.filter(sendable).length;
    const byLang = d.languages.map(l => `${l.toUpperCase()} ${clients.filter(c => c.lang === l).length}`).join(" · ");
    $("content").innerHTML = `
      ${d.configured ? "" : `<div class="notice error" style="margin-bottom:14px">Sending is off: the RESEND_API_KEY secret is missing on the worker.</div>`}
      <div class="metrics">
        <div class="metric"><span>AuraMenu clients</span><strong>${clients.length}</strong></div>
        <div class="metric good"><span>Can receive emails</span><strong>${reachable}</strong></div>
        <div class="metric warn"><span>No email / unsubscribed</span><strong>${clients.length - reachable}</strong></div>
        <div class="metric"><span>Languages</span><strong style="font-size:15px">${esc(byLang)}</strong></div>
      </div>

      <section class="panel">
        <div class="panel-head"><div><h2>1 · Choose clients</h2><p>Each client gets the email in the language shown here. Change it from the dropdown, it saves right away.</p></div><span class="status" id="mmSelCount"></span></div>
        <div class="mm-toolbar">
          <input type="search" id="mmSearch" placeholder="Search name, email, slug…" value="${esc(ui.search)}">
          <select id="mmLangFilter"><option value="">All languages</option>${d.languages.map(l => `<option value="${l}" ${ui.langFilter === l ? "selected" : ""}>${LANG_NAMES[l]}</option>`).join("")}</select>
          <select id="mmStatusFilter"><option value="">All clients</option><option value="active" ${ui.statusFilter === "active" ? "selected" : ""}>Active (approved & paid)</option><option value="pending" ${ui.statusFilter === "pending" ? "selected" : ""}>Not active yet</option></select>
          <button class="btn btn-light btn-sm" type="button" id="mmSelectAll">Select all shown</button>
          <button class="btn btn-light btn-sm" type="button" id="mmSelectNone">Clear</button>
        </div>
        <div class="table-wrap"><table class="data-table mm-table"><thead><tr><th></th><th>Restaurant</th><th>Email</th><th>Email language</th><th>Status</th><th>Last email</th></tr></thead><tbody id="mmRows"></tbody></table></div>
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>2 · Write the email</h2><p>Pick a template, then edit each language. You only need to edit the languages your selected clients use.</p></div></div>
        <div class="mm-compose">
          <div>
            <div class="mm-templates" id="mmTemplates"></div>
            <div class="mm-mascots" id="mmMascots"></div>
            <div class="mm-tabs" id="mmTabs"></div>
            <div class="mm-fields" id="mmFields"></div>
            <p class="mm-hint">Personalise with <code>{{name}}</code> (contact name), <code>{{business}}</code> (restaurant) and <code>{{menu_url}}</code> (their menu link). Leave a blank line between paragraphs.</p>
            <div class="mm-send">
              <div class="mm-send-row"><input type="email" id="mmTestTo" placeholder="Your email for a test"><button class="btn btn-light" type="button" id="mmTest">Send test (<bdi id="mmTestLang"></bdi>)</button></div>
              <button class="btn btn-dark mm-big" type="button" id="mmSend"></button>
              <div id="mmResult"></div>
            </div>
          </div>
          <div class="mm-preview">
            <div class="mm-preview-head"><strong id="mmPreviewSubject">Preview</strong><span id="mmPreviewLang"></span></div>
            <iframe id="mmFrame" title="Email preview" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>
          </div>
        </div>
      </section>

      <section class="panel"><div class="panel-head"><div><h2>Sent emails</h2><p>Last 30 sends.</p></div></div><div id="mmHistory"><p>Loading…</p></div></section>`;

    renderRows();
    renderComposer();
    bindStatic();
    loadHistory();
  }

  function renderRows() {
    const rows = visibleClients().map(c => {
      const disabled = !sendable(c);
      const why = !c.hasEmail ? "No email" : c.unsubscribed ? "Unsubscribed" : "";
      const active = c.status === "approved" && c.paymentStatus === "paid";
      return `<tr>
        <td><input type="checkbox" data-mm-pick="${esc(c.id)}" ${ui.selected.has(c.id) ? "checked" : ""} ${disabled ? "disabled" : ""} aria-label="Select ${esc(c.businessName)}"></td>
        <td><div class="mm-name"><strong>${esc(c.businessName || "—")}</strong><small>${esc(c.contactName || "")}${c.slug ? " · auramenu.space/" + esc(c.slug) : ""}${c.plan ? " · " + esc(c.plan) : ""}</small></div></td>
        <td>${c.hasEmail ? esc(c.email) : '<span class="pill warn">No email</span>'}${c.unsubscribed ? ' <span class="pill warn">Unsubscribed</span>' : ""}</td>
        <td><select class="mm-lang" data-mm-lang="${esc(c.id)}" ${ui.data.canSend ? "" : "disabled"}>${ui.data.languages.map(l => `<option value="${l}" ${c.lang === l ? "selected" : ""}>${LANG_NAMES[l]}</option>`).join("")}</select></td>
        <td><span class="pill ${active ? "ok" : "warn"}">${active ? "Active" : esc(c.status || "pending")}</span></td>
        <td><small>${fmtDate(c.lastSentAt)}</small>${why ? `<small style="display:block;color:var(--muted)">${why}</small>` : ""}</td>
      </tr>`;
    }).join("");
    $("mmRows").innerHTML = rows || `<tr><td colspan="6"><div class="empty">No clients match.</div></td></tr>`;
    $("mmRows").querySelectorAll("[data-mm-pick]").forEach(box => box.addEventListener("change", () => {
      if (box.checked) ui.selected.add(box.dataset.mmPick); else ui.selected.delete(box.dataset.mmPick);
      updateSendButton();
    }));
    $("mmRows").querySelectorAll("[data-mm-lang]").forEach(select => select.addEventListener("change", async () => {
      select.disabled = true;
      try {
        const res = await api(`${API}/clients/${encodeURIComponent(select.dataset.mmLang)}`, { method: "PATCH", body: JSON.stringify({ lang: select.value }) });
        const i = ui.data.clients.findIndex(c => c.id === res.client.id);
        if (i >= 0) ui.data.clients[i] = res.client;
        updateSendButton();
      } catch (error) { alert(error.message); }
      select.disabled = !ui.data.canSend;
    }));
    updateSendButton();
  }

  function renderComposer() {
    const d = ui.data;
    $("mmTemplates").innerHTML = d.templates.map(t => `<button type="button" class="mm-chip ${t.id === ui.template ? "active" : ""}" data-mm-template="${t.id}">${esc(t.label)}</button>`).join("");
    $("mmMascots").innerHTML = `<span>Chef Buddy:</span>` + ["wave", "celebrate", "thinking"].map(m => `<img src="/email/auramenu/chef-buddy-${m}.gif" alt="${m}" title="${m}" data-mm-mascot="${m}" class="${ui.mascot === m ? "active" : ""}">`).join("");
    const counts = selectedByLang();
    $("mmTabs").innerHTML = d.languages.map(l => `<button type="button" class="mm-tab ${l === ui.tab ? "active" : ""}" data-mm-tab="${l}"><bdi>${LANG_NAMES[l]}</bdi><span class="n">${counts[l] ? counts[l] + " selected" : ""}</span></button>`).join("");
    const c = ui.content[ui.tab] || {};
    const field = ([key, label, kind]) => `<label>${esc(label)}${kind === "textarea"
      ? `<textarea data-mm-field="${key}" dir="${ui.tab === "ar" ? "rtl" : "ltr"}">${esc(c[key] || "")}</textarea>`
      : `<input data-mm-field="${key}" value="${esc(c[key] || "")}" dir="${ui.tab === "ar" && !key.endsWith("Url") ? "rtl" : "ltr"}">`}</label>`;
    const byKey = Object.fromEntries(FIELDS.map(f => [f[0], f]));
    $("mmFields").innerHTML = [
      field(byKey.subject), field(byKey.preheader), field(byKey.headline), field(byKey.body),
      `<div class="pair">${field(byKey.coupon)}${field(byKey.expiry)}</div>`,
      `<div class="pair">${field(byKey.ctaLabel)}${field(byKey.ctaUrl)}</div>`,
      field(byKey.imageUrl),
    ].join("");

    $("mmTemplates").querySelectorAll("[data-mm-template]").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.mmTemplate === ui.template) return;
      if (!confirm("Switch template? Your edits in all languages will be replaced by the new template's text.")) return;
      ui.template = b.dataset.mmTemplate; copyDefaults(ui.template); renderComposer(); preview();
    }));
    $("mmMascots").querySelectorAll("[data-mm-mascot]").forEach(img => img.addEventListener("click", () => { ui.mascot = img.dataset.mmMascot; renderComposer(); preview(); }));
    $("mmTabs").querySelectorAll("[data-mm-tab]").forEach(b => b.addEventListener("click", () => { ui.tab = b.dataset.mmTab; renderComposer(); preview(); }));
    $("mmFields").querySelectorAll("[data-mm-field]").forEach(input => input.addEventListener("input", () => {
      (ui.content[ui.tab] ||= {})[input.dataset.mmField] = input.value;
      clearTimeout(ui.previewTimer); ui.previewTimer = setTimeout(preview, 400);
    }));
    $("mmTestLang").textContent = LANG_NAMES[ui.tab];
  }

  function updateSendButton() {
    const counts = selectedByLang();
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const parts = Object.entries(counts).map(([l, n]) => `${n} ${l.toUpperCase()}`).join(", ");
    const btn = $("mmSend");
    if (!btn) return;
    btn.textContent = total ? `Send to ${total} client${total === 1 ? "" : "s"} (${parts})` : "Select clients to send";
    btn.disabled = !total || !ui.data.canSend || !ui.data.configured || total > ui.data.maxRecipients;
    if (total > ui.data.maxRecipients) btn.textContent = `Too many: max ${ui.data.maxRecipients} per send`;
    $("mmSelCount").textContent = `${total} selected`;
    $("mmTabs")?.querySelectorAll("[data-mm-tab]").forEach(b => { b.querySelector(".n").textContent = counts[b.dataset.mmTab] ? `${counts[b.dataset.mmTab]} selected` : ""; });
  }

  async function preview() {
    try {
      const firstSelected = ui.data.clients.find(c => ui.selected.has(c.id) && c.lang === ui.tab);
      const res = await api(`${API}/preview`, { method: "POST", body: JSON.stringify({ template: ui.template, lang: ui.tab, content: ui.content, mascot: ui.mascot, menuId: firstSelected?.id }) });
      $("mmFrame").srcdoc = res.html;
      $("mmPreviewSubject").textContent = res.subject;
      $("mmPreviewLang").textContent = `${LANG_NAMES[res.lang]}${firstSelected ? " · as " + firstSelected.businessName : " · sample client"}`;
    } catch (error) { $("mmPreviewSubject").textContent = error.message; }
  }

  function bindStatic() {
    $("mmSearch").addEventListener("input", e => { ui.search = e.target.value; renderRows(); });
    $("mmLangFilter").addEventListener("change", e => { ui.langFilter = e.target.value; renderRows(); });
    $("mmStatusFilter").addEventListener("change", e => { ui.statusFilter = e.target.value; renderRows(); });
    $("mmSelectAll").addEventListener("click", () => { visibleClients().filter(sendable).forEach(c => ui.selected.add(c.id)); renderRows(); });
    $("mmSelectNone").addEventListener("click", () => { ui.selected.clear(); renderRows(); });
    $("mmTest").addEventListener("click", async () => {
      const to = $("mmTestTo").value.trim();
      if (!to) return $("mmTestTo").focus();
      const btn = $("mmTest"); btn.disabled = true;
      try {
        await api(`${API}/test`, { method: "POST", body: JSON.stringify({ template: ui.template, lang: ui.tab, content: ui.content, mascot: ui.mascot, to }) });
        result(true, `Test email (${LANG_NAMES[ui.tab]}) sent to ${esc(to)}.`);
      } catch (error) { result(false, esc(error.message)); }
      btn.disabled = false;
    });
    $("mmSend").addEventListener("click", async () => {
      const ids = ui.data.clients.filter(c => ui.selected.has(c.id) && sendable(c)).map(c => c.id);
      const counts = selectedByLang();
      const missing = Object.keys(counts).filter(l => !String(ui.content[l]?.subject || "").trim() || !(String(ui.content[l]?.headline || "").trim() || String(ui.content[l]?.body || "").trim()));
      if (missing.length) return result(false, `Write a subject and a message for: ${missing.map(l => LANG_NAMES[l]).join(", ")}.`);
      const summary = Object.entries(counts).map(([l, n]) => `${n} in ${LANG_NAMES[l]}`).join(", ");
      if (!confirm(`Send this email to ${ids.length} client${ids.length === 1 ? "" : "s"} (${summary})?\n\nThis cannot be undone.`)) return;
      const btn = $("mmSend"); btn.disabled = true; btn.textContent = "Sending…";
      try {
        const res = await api(`${API}/send`, { method: "POST", body: JSON.stringify({ template: ui.template, content: ui.content, mascot: ui.mascot, menuIds: ids }) });
        const skipped = (res.skipped || []).map(s => `${esc(s.name || s.id)} (${SKIP_REASON[s.reason] || s.reason})`).join(", ");
        result(true, `Sent ${res.sent} email${res.sent === 1 ? "" : "s"}${res.failed ? `, ${res.failed} failed` : ""}.${skipped ? `<br>Skipped: ${skipped}` : ""}`);
        ui.selected.clear();
        ui.data = await api(`${API}/clients`);
        renderRows(); loadHistory();
      } catch (error) { result(false, esc(error.message)); updateSendButton(); }
    });
  }

  function result(ok, html) { $("mmResult").innerHTML = `<div class="mm-result ${ok ? "ok" : "err"}">${html}</div>`; }

  async function loadHistory() {
    try {
      const { batches } = await api(`${API}/history`);
      const names = Object.fromEntries(ui.data.templates.map(t => [t.id, t.label]));
      $("mmHistory").innerHTML = batches.length
        ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Template</th><th>Languages</th><th>Sent</th><th>Failed</th><th>By</th></tr></thead><tbody>${batches.map(b => `<tr><td>${fmtDate(b.created_at)}</td><td>${esc(names[b.template] || b.template)}</td><td>${esc(String(b.langs || "").toUpperCase())}</td><td>${Number(b.sent) || 0}</td><td>${Number(b.failed) || 0}</td><td>${esc(b.actor || "")}</td></tr>`).join("")}</tbody></table></div>`
        : '<div class="empty">No emails sent yet.</div>';
    } catch (error) { $("mmHistory").innerHTML = `<div class="notice error">${esc(error.message)}</div>`; }
  }

  const originalOpenView = openView;
  openView = async function(view) {
    if (view !== VIEW_ID) return originalOpenView(view);
    state.view = VIEW_ID;
    location.hash = VIEW_ID;
    buildNav();
    $("pageTitle").textContent = VIEW_LABEL;
    $("pageSubtitle").textContent = "Send offers and news to AuraMenu clients, each in their own language.";
    $("content").innerHTML = '<section class="panel"><p>Loading…</p></section>';
    try {
      ui.data = await api(`${API}/clients`);
      if (!ui.content.tr) copyDefaults(ui.template);
      render();
      preview();
    } catch (error) {
      if (error.status === 401) return checkSession();
      $("content").innerHTML = `<section class="panel"><div class="notice error">${esc(error.message)}</div></section>`;
    }
  };

  if (!$("dashboardView").classList.contains("hidden")) buildNav();
})();
