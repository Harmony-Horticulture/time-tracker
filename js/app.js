// =====================================================================
// Harmony Horticulture Time Tracker: screens
// =====================================================================
(function () {
  const S = window.Store;
  const cfg = window.HH_CONFIG || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    me: null,
    lists: { clients: [], materials: [], serviceTypes: [] },
    profiles: [],
    view: "log",
    form: null, // the time entry being written or edited
    returnView: null,
    weekStart: null,
    review: null,
    check: null,
    listsTab: "clients",
    rc: null, // receipts page
    mi: null, // mileage page
  };

  // ---------- small helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // local date, not UTC
  const today = () => isoDate(new Date());
  const parseISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return isoDate(d); };
  const mondayOf = (s) => { const d = parseISO(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return isoDate(d); };
  const niceDate = (s, opts) => parseISO(s).toLocaleDateString(undefined, opts || { weekday: "short", month: "short", day: "numeric" });
  const fmtH = (n) => (Math.round(n * 100) / 100).toFixed(2);
  const sumH = (list) => list.reduce((s, e) => s + e.hours, 0);
  const isAdmin = () => state.me && state.me.role === "admin";
  const ROLES = [["consultant", "Consultant"], ["technician", "Technician"], ["admin", "Admin"]];
  const roleLabel = (r) => (ROLES.find((x) => x[0] === r) || [r, r])[1];
  const roleOptions = (sel) => ROLES.map(([v, l]) => `<option value="${v}" ${v === sel ? "selected" : ""}>${l}</option>`).join("");
  const monthStart = () => today().slice(0, 8) + "01";
  const clientById = (id) => state.lists.clients.find((c) => c.id === Number(id));
  // Each person has an internal client "Admin - Their Name" for admin time
  const isAdminClient = (c) => !!c && /^admin - /i.test(c.name);
  function adminClientFor(userId) {
    const p = (state.profiles || []).find((x) => x.id === userId) || (state.me && state.me.id === userId ? state.me : null);
    if (!p || !p.full_name) return null;
    const want = ("admin - " + p.full_name).toLowerCase().trim();
    return state.lists.clients.find((c) => c.active && c.name.toLowerCase().trim() === want) || null;
  }
  const personName = (id) => { const p = state.profiles.find((x) => x.id === id); return p ? p.full_name || p.email : id === (state.me && state.me.id) ? state.me.full_name : "Someone"; };

  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 6000 : 3000);
  }
  const fail = (err) => toast(S.friendlyError(err), true);

  function modal(html, onMount) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
    const close = () => { root.innerHTML = ""; };
    $(".modal-back", root).addEventListener("click", (e) => { if (e.target.classList.contains("modal-back")) close(); });
    if (onMount) onMount($(".modal", root), close);
    return close;
  }
  function confirmBox(title, text, okLabel = "OK", cancelLabel = "Cancel") {
    return new Promise((resolve) => {
      modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-no>${esc(cancelLabel)}</button><button data-yes>${esc(okLabel)}</button></div>`, (m, close) => {
        $("[data-yes]", m).onclick = () => { close(); resolve(true); };
        $("[data-no]", m).onclick = () => { close(); resolve(false); };
      });
    });
  }

  // =====================================================================
  // Sign in (TT-01)
  // =====================================================================
  const LOCK_KEY = "hh_failed_signins";
  function failedCount(email) {
    try { return (JSON.parse(localStorage.getItem(LOCK_KEY)) || {})[email.toLowerCase()] || 0; } catch (e) { return 0; }
  }
  function setFailed(email, n) {
    try {
      const all = JSON.parse(localStorage.getItem(LOCK_KEY)) || {};
      if (n) all[email.toLowerCase()] = n; else delete all[email.toLowerCase()];
      localStorage.setItem(LOCK_KEY, JSON.stringify(all));
    } catch (e) { /* ignore */ }
  }

  function showAuth(html) {
    $("#loading").classList.add("hidden");
    $("#appView").classList.add("hidden");
    $("#authView").classList.remove("hidden");
    $("#authContent").innerHTML = html;
    addPasswordToggles($("#authContent"));
  }

  // Eye button on password boxes so people can check what they typed
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function addPasswordToggles(root) {
    $$('input[type="password"]', root).forEach((input) => {
      const wrap = document.createElement("div");
      wrap.className = "pw-wrap";
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "pw-toggle"; btn.innerHTML = EYE;
      btn.setAttribute("aria-label", "Show password");
      btn.onclick = () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.innerHTML = show ? EYE_OFF : EYE;
        btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
        input.focus();
      };
      wrap.appendChild(btn);
    });
  }

  function renderSignIn(message) {
    if (S.mode === "demo") {
      const people = S.demoPeople();
      showAuth(`
        <h1>Welcome</h1>
        <p class="muted small" style="text-align:center">Demo mode. Pick someone to try the app as. Nothing here is saved online.</p>
        ${people.map((p) => `<button class="primary ${p.role === "admin" ? "" : "secondary"}" data-as="${esc(p.id)}" style="margin-bottom:8px">Sign in as ${esc(p.full_name)} · ${roleLabel(p.role)}</button>`).join("")}
      `);
      $$("[data-as]").forEach((b) => (b.onclick = () => S.signInAs(b.dataset.as)));
      return;
    }
    showAuth(`
      <h1>Sign in</h1>
      ${message ? `<p class="small" style="color:var(--green);text-align:center">${esc(message)}</p>` : ""}
      <form id="signinForm" novalidate>
        <div class="field"><label for="siEmail">Email</label><input id="siEmail" type="email" autocomplete="username" required></div>
        <div class="field"><label for="siPass">Password</label><input id="siPass" type="password" autocomplete="current-password" required></div>
        <div id="siError" class="error-text"></div>
        <button class="primary" type="submit">Sign in</button>
      </form>
      <p class="small" style="text-align:center;margin-top:16px"><a href="#" id="forgotLink">Forgot your password?</a></p>
      <p class="hint" style="text-align:center">This app is invite-only. Ask an admin for an invitation.</p>
    `);
    $("#signinForm").onsubmit = async (ev) => {
      ev.preventDefault();
      const email = $("#siEmail").value.trim();
      const pass = $("#siPass").value;
      const err = $("#siError");
      if (!email || !pass) { err.textContent = "Enter your email and password."; return; }
      if (failedCount(email) >= 5) {
        err.innerHTML = 'Too many tries. Please <a href="#" id="resetNow">reset your password</a>.';
        $("#resetNow").onclick = (e) => { e.preventDefault(); renderForgot(email); };
        return;
      }
      try {
        await S.signIn(email, pass);
        setFailed(email, 0);
      } catch (e) {
        const msg = S.friendlyError(e);
        if (!/don't match/.test(msg)) { err.textContent = msg; return; } // only wrong passwords count toward the limit
        const n = failedCount(email) + 1;
        setFailed(email, n);
        err.textContent = msg + (n >= 5 ? " You've tried 5 times, so please reset your password." : "");
        if (n >= 5) renderForgot(email);
      }
    };
    $("#forgotLink").onclick = (e) => { e.preventDefault(); renderForgot($("#siEmail").value); };
  }

  function renderForgot(email) {
    showAuth(`
      <h1>Reset password</h1>
      <p class="small muted">We'll email you a link to choose a new password.</p>
      <div class="field"><label for="fpEmail">Email</label><input id="fpEmail" type="email" value="${esc(email || "")}"></div>
      <button class="primary" id="fpSend">Email me a reset link</button>
      <p class="small" style="text-align:center;margin-top:16px"><a href="#" id="backSignIn">Back to sign in</a></p>
    `);
    $("#fpSend").onclick = async () => {
      const e = $("#fpEmail").value.trim();
      if (!e) return;
      try {
        await S.sendPasswordReset(e);
        setFailed(e, 0);
        renderSignIn("Check your email for a reset link.");
      } catch (err) { fail(err); }
    };
    $("#backSignIn").onclick = (ev) => { ev.preventDefault(); renderSignIn(); };
  }

  function renderSetPassword() {
    showAuth(`
      <h1>Choose your password</h1>
      <p class="small muted">Welcome, ${esc(state.me.full_name || state.me.email)}. Pick a password you'll use to sign in from now on (at least 8 characters).</p>
      <div class="field"><label for="np1">New password</label><input id="np1" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="np2">Type it again</label><input id="np2" type="password" autocomplete="new-password"></div>
      <div id="npErr" class="error-text"></div>
      <button class="primary" id="npSave">Save password</button>
    `);
    $("#npSave").onclick = async () => {
      const a = $("#np1").value, b = $("#np2").value;
      if (a.length < 8) { $("#npErr").textContent = "Use at least 8 characters."; return; }
      if (a !== b) { $("#npErr").textContent = "The two passwords don't match."; return; }
      try { await S.setPassword(a); state.me.needs_password = false; startApp(); } catch (e) { fail(e); }
    };
  }

  // =====================================================================
  // App shell and navigation
  // =====================================================================
  const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    log: svg('<path d="M12 5v14M5 12h14"/>'),
    mytime: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    review: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    check: svg('<path d="M9 11l2.5 2.5L16 9"/><rect x="3.5" y="3.5" width="17" height="17" rx="2"/>'),
    people: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.7 3.5 2.8 3.5 5.7"/>'),
    lists: svg('<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
    mileage: svg('<path d="M5 17h14M6.5 17l1.6-5.2A2 2 0 0 1 10 10.4h4a2 2 0 0 1 1.9 1.4L17.5 17"/><circle cx="8" cy="18.5" r="1.5"/><circle cx="16" cy="18.5" r="1.5"/><path d="M12 3v4M9.5 5.5 12 3l2.5 2.5"/>'),
    receipts: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
    report: svg('<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
    home: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>'),
    leads: svg('<rect x="3" y="4" width="5" height="16" rx="1.2"/><rect x="9.5" y="4" width="5" height="11" rx="1.2"/><rect x="16" y="4" width="5" height="7" rx="1.2"/>'),
    sops: svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a1.5 1.5 0 0 0-1.5-1.5h-5A1.5 1.5 0 0 1 4 17z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 0 1.5-1.5z"/>'),
  };
  // "Build a report" opens the separate report-building app, for every role
  const reportUrl = () => (window.HH_CONFIG && window.HH_CONFIG.REPORT_BUILDER_URL) || "https://harmony-horticulture.github.io/report-builder/";
  const reportLink = (cls, inner) => `<a class="${cls}" href="${esc(reportUrl())}">${inner}</a>`;
  // "SOPs" opens the SOP library, which lives in the report-building app (same login), for every role
  const sopsUrl = () => reportUrl().replace(/\/?$/, "/") + "sops.html";
  const sopsLink = (cls, inner) => `<a class="${cls}" href="${esc(sopsUrl())}">${inner}</a>`;
  // "All apps" opens the home page that links to every app the person's role can use (it lives in the report-building app, same login)
  const homeUrl = () => reportUrl().replace(/\/?$/, "/") + "home.html";
  const homeLink = (cls, inner) => `<a class="${cls}" href="${esc(homeUrl())}">${inner}</a>`;
  // "Leads" opens the Harmony Leads board, for admins (the database keeps leads to admins too)
  const leadsUrl = () => reportUrl().replace(/\/?$/, "/") + "leads-app/";
  const leadsLink = (cls, inner) => `<a class="${cls}" href="${esc(leadsUrl())}">${inner}</a>`;
  function navItems() {
    const items = [
      { id: "log", label: "Log time" },
      { id: "mytime", label: "My time" },
      { id: "receipts", label: "Receipts" },
      { id: "mileage", label: "Mileage" },
    ];
    if (isAdmin()) items.push({ id: "review", label: "Time reports", admin: true }, { id: "check", label: "Consultant check", admin: true }, { id: "people", label: "People", admin: true }, { id: "lists", label: "Lists", admin: true });
    return items;
  }
  function renderNav() {
    const items = navItems();
    let side = homeLink("nav-link", `${ICONS.home}<span>All apps</span>`);
    let shownAdmin = false;
    const otherApps = () => reportLink("nav-link", `${ICONS.report}<span>Build a report</span>`) + sopsLink("nav-link", `${ICONS.sops}<span>SOPs</span>`) + (isAdmin() ? leadsLink("nav-link", `${ICONS.leads}<span>Leads</span>`) : "");
    items.forEach((i) => {
      if (i.admin && !shownAdmin) { side += otherApps(); }
      if (i.admin && !shownAdmin) { side += `<div class="nav-label">Admin</div>`; shownAdmin = true; }
      side += `<button type="button" data-view="${i.id}" class="${state.view === i.id ? "active" : ""}">${ICONS[i.id]}<span>${esc(i.label)}</span></button>`;
    });
    if (!shownAdmin) side += otherApps();
    $("#sideNav").innerHTML = side;
    $$("[data-home-link]").forEach((a) => (a.href = homeUrl()));
    // Phone menu: big buttons with icons; past the first four, the rest open from More (js/bottomnav.js)
    const bottom = items.map((i) => `<button type="button" data-view="${i.id}" class="${state.view === i.id ? "active" : ""}">${ICONS[i.id] || ""}<span>${esc(i.label)}</span></button>`);
    bottom.splice(4, 0, reportLink("nav-link", `${ICONS.report}<span>Report</span>`), sopsLink("nav-link", `${ICONS.sops}<span>SOPs</span>`), ...(isAdmin() ? [leadsLink("nav-link", `${ICONS.leads}<span>Leads</span>`)] : []), homeLink("nav-link", `${ICONS.home}<span>All apps</span>`));
    $("#bottomNav").innerHTML = bottom.join("");
    $$("[data-view]").forEach((b) => (b.onclick = () => go(b.dataset.view)));
  }
  function go(view) {
    if (!navItems().some((i) => i.id === view)) view = "log";
    state.view = view;
    if (view === "review") state.unbilled = null; // fresh "Not billed yet" numbers each time the page is opened
    $$(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "view-" + view));
    renderNav();
    ({ log: renderLog, mytime: renderMyTime, review: renderReview, check: renderCheck, people: renderPeople, lists: renderLists, receipts: renderReceipts, mileage: renderMileage })[view]();
    renderClockNag();
    window.scrollTo(0, 0);
  }

  // =====================================================================
  // Mileage (supabase/10_mileage.sql). Harmony pays mileage, not fuel.
  // Kept deliberately plain: where, how many miles, save.
  // =====================================================================
  const fmtMi = (n) => (Math.round((n || 0) * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
  const monthLabel = (ym) => parseISO(ym + "-01").toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const monthEnd = (ym) => { const d = parseISO(ym + "-01"); d.setMonth(d.getMonth() + 1); d.setDate(0); return isoDate(d); };
  const addMonths = (ym, n) => { const d = parseISO(ym + "-01"); d.setMonth(d.getMonth() + n); return isoDate(d).slice(0, 7); };
  const blankTrip = () => ({ id: null, trip_date: today(), client_id: null, place: "", miles: "", round_trip: false, note: "" });

  async function renderMileage() {
    const el = $("#view-mileage");
    if (!state.mi) state.mi = { tab: "mine", form: blankTrip(), month: today().slice(0, 7), rate: undefined, all: { from: monthStart(), to: today(), userId: "", paid: "unpaid" } };
    const mi = state.mi;
    if (mi.rate === undefined) { try { mi.rate = await S.mileageRate(); } catch (e) { mi.rate = null; } }
    const tabs = [["mine", "My mileage"]];
    if (isAdmin()) tabs.push(["everyone", "Everyone's mileage"]);
    if (!tabs.some((t) => t[0] === mi.tab)) mi.tab = "mine";
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Harmony pays for the miles you drive for work</p><h1>Mileage</h1></div></div>
      ${tabs.length > 1 ? `<div class="tabs">${tabs.map(([id, label]) => `<button type="button" data-mitab="${id}" class="${mi.tab === id ? "active" : ""}">${esc(label)}</button>`).join("")}</div>` : ""}
      <div id="miBody"></div>`;
    $$("[data-mitab]", el).forEach((b) => (b.onclick = () => { mi.tab = b.dataset.mitab; renderMileage(); }));
    if (mi.tab === "everyone") return renderMileageAdmin($("#miBody"));
    renderTripForm($("#miBody"));
  }

  function renderTripForm(body) {
    const mi = state.mi;
    const f = mi.form;
    const client = clientById(f.client_id);
    const whereText = client ? client.name : f.place || "";
    const rateTxt = mi.rate != null ? `$${Number(mi.rate).toFixed(3).replace(/0$/, "")} a mile` : "";
    body.innerHTML = `
      <div class="card">
        <h2 style="margin-top:0">${f.id ? "Change this trip" : "Log a trip"}</h2>
        <p class="small muted" style="margin-top:0">Add each drive you make for work: to a client, to pick up supplies, or between jobs.</p>
        <div class="field"><label for="miDate">1. What day? <span class="req">*</span></label>
          <input type="date" id="miDate" value="${esc(f.trip_date)}" max="${today()}"></div>
        <div class="field"><label for="miWhere">2. Where did you go? <span class="req">*</span></label>
          <div id="miChips" class="btn-row" style="margin-bottom:8px"></div>
          <input type="text" id="miWhere" list="miClientList" autocomplete="off" placeholder="Start typing a client, or type a place like Home Depot" value="${esc(whereText)}">
          <datalist id="miClientList">${state.lists.clients.filter((c) => c.active && !isAdminClient(c)).map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>
          <p class="hint" id="miWhereHint">${client ? "Client: " + esc(client.name) : whereText ? "Place: " + esc(whereText) : ""}</p></div>
        <div class="field"><label for="miMiles">3. How many miles? <span class="req">*</span></label>
          <input type="number" id="miMiles" inputmode="decimal" min="0.1" max="1000" step="0.1" placeholder="e.g. 12.5" value="${esc(f.miles)}" style="max-width:180px">
          <p class="hint">Check your trip meter, or look up the drive in Google Maps.</p></div>
        <div class="field"><label class="check" style="font-size:1.05rem"><input type="checkbox" id="miRound" ${f.round_trip ? "checked" : ""}> I drove there and back (doubles the miles)</label></div>
        <div class="field"><label for="miNote">Note <span class="muted small">(optional)</span></label>
          <input type="text" id="miNote" maxlength="300" placeholder="e.g. picked up mulch for the Smith job" value="${esc(f.note || "")}"></div>
        <p id="miTotal" class="stat" style="margin:4px 0 14px"></p>
        <p class="error-text" id="miErr"></p>
        <div class="btn-row">
          <button type="button" id="miSave" style="font-size:1.05rem;padding:12px 22px">${f.id ? "Save changes" : "Save trip"}</button>
          ${f.id ? `<button type="button" class="secondary" id="miCancel">Cancel</button>` : ""}
        </div>
      </div>
      <div class="card">
        <div class="page-head" style="margin:0 0 6px">
          <h2 style="margin:0">My trips · ${esc(monthLabel(mi.month))}</h2>
          <div class="week-nav">
            <button type="button" class="secondary small" id="miPrev" aria-label="Previous month">◀</button>
            <button type="button" class="secondary small" id="miThis">This month</button>
            <button type="button" class="secondary small" id="miNext" aria-label="Next month">▶</button>
          </div>
        </div>
        <div id="miList" class="muted">Loading…</div>
      </div>`;

    const where = $("#miWhere");
    const readWhere = () => {
      const v = where.value.trim();
      const c = state.lists.clients.find((x) => x.active && x.name.toLowerCase() === v.toLowerCase());
      f.client_id = c ? c.id : null;
      f.place = c ? "" : v;
      $("#miWhereHint").textContent = c ? "Client: " + c.name : v ? "Place: " + v : "";
    };
    const showTotal = () => {
      const m = Number($("#miMiles").value);
      const total = m > 0 ? m * ($("#miRound").checked ? 2 : 1) : 0;
      const box = $("#miTotal");
      if (!total) { box.innerHTML = `<span class="label">This trip</span><div class="small muted">Fill in the miles to see what you'll be paid${rateTxt ? " (" + esc(rateTxt) + ")" : ""}.</div>`; return; }
      box.innerHTML = `<span class="label">This trip</span><div class="num">${fmtMi(total)} miles${mi.rate != null ? " · " + money(total * mi.rate) : ""}</div>${rateTxt ? `<div class="small muted">at ${esc(rateTxt)}, the federal (IRS) rate</div>` : ""}`;
    };
    body.addEventListener("input", () => { if ($("#miErr")) $("#miErr").textContent = ""; });
    where.addEventListener("input", readWhere);
    where.addEventListener("change", readWhere);
    $("#miMiles").addEventListener("input", showTotal);
    $("#miRound").addEventListener("change", showTotal);
    showTotal();

    // Quick picks: clients you logged time for that day
    const drawChips = async () => {
      const day = $("#miDate").value;
      let rows = [];
      try { rows = await S.listEntries({ userId: state.me.id, from: day, to: day }); } catch (e) { rows = []; }
      const seen = [];
      rows.forEach((e) => { const c = clientById(e.client_id); if (c && !isAdminClient(c) && !seen.includes(c)) seen.push(c); });
      const box = $("#miChips");
      if (!box) return;
      box.innerHTML = seen.length ? `<span class="small muted" style="width:100%">You logged time here that day. Tap one:</span>` + seen.slice(0, 6).map((c) => `<button type="button" class="secondary small" data-michip="${c.id}">${esc(c.name)}</button>`).join("") : "";
      $$("[data-michip]", box).forEach((b) => (b.onclick = () => { where.value = clientById(b.dataset.michip).name; readWhere(); $("#miMiles").focus(); }));
    };
    $("#miDate").addEventListener("change", drawChips);
    drawChips();

    $("#miSave").onclick = async () => {
      readWhere();
      Object.assign(f, { trip_date: $("#miDate").value, miles: $("#miMiles").value, round_trip: $("#miRound").checked, note: $("#miNote").value });
      $("#miErr").textContent = "";
      const btn = $("#miSave");
      btn.disabled = true;
      try {
        await S.saveTrip(f);
        const total = Number(f.miles) * (f.round_trip ? 2 : 1);
        toast(f.id ? "Trip updated." : `Saved: ${fmtMi(total)} miles${mi.rate != null ? ", " + money(total * mi.rate) : ""}.`);
        mi.month = f.trip_date.slice(0, 7);
        mi.form = blankTrip();
        mi.adminRows = null;
        renderMileage();
      } catch (e) { $("#miErr").textContent = S.friendlyError(e); btn.disabled = false; }
    };
    if ($("#miCancel")) $("#miCancel").onclick = () => { mi.form = blankTrip(); renderMileage(); };
    $("#miPrev").onclick = () => { mi.month = addMonths(mi.month, -1); renderTripForm(body); };
    $("#miNext").onclick = () => { mi.month = addMonths(mi.month, 1); renderTripForm(body); };
    $("#miThis").onclick = () => { mi.month = today().slice(0, 7); renderTripForm(body); };
    drawMyTrips();
  }

  async function drawMyTrips() {
    const mi = state.mi;
    let rows = [];
    try { rows = await S.listTrips({ userId: state.me.id, from: mi.month + "-01", to: monthEnd(mi.month) }); } catch (e) { const b = $("#miList"); if (b) b.textContent = S.friendlyError(e); return; }
    const box = $("#miList");
    if (!box) return;
    box.classList.remove("muted");
    const miles = rows.reduce((n, t) => n + t.total_miles, 0);
    const amt = rows.reduce((n, t) => n + (t.amount || 0), 0);
    const unpaid = rows.filter((t) => !t.paid_at).reduce((n, t) => n + (t.amount || 0), 0);
    box.innerHTML = !rows.length ? `<p class="muted">No trips this month yet.</p>` : `
      <div class="stat-row">
        <div class="stat"><div class="label">Miles</div><div class="num">${fmtMi(miles)}</div></div>
        <div class="stat"><div class="label">Total</div><div class="num">${money(amt)}</div></div>
        <div class="stat"><div class="label">Not paid yet</div><div class="num">${money(unpaid)}</div></div>
      </div>
      ${rows.map((t) => `
        <div class="entry">
          <div>
            <div class="title">${esc(t.where || "Trip")}</div>
            <div class="meta">${esc(niceDate(t.trip_date))} · ${fmtMi(t.miles)} mi${t.round_trip ? " there and back" : " one way"}${t.note ? " · " + esc(t.note) : ""}</div>
            <div class="meta">${t.paid_at ? `<span class="badge">Paid ${esc(niceDate(t.paid_at.slice(0, 10)))}</span>` : `<span class="badge oneoff">Not paid yet</span>`}</div>
          </div>
          <div style="text-align:right">
            <div class="hrs">${fmtMi(t.total_miles)} mi</div>
            <div class="small">${t.amount != null ? money(t.amount) : ""}</div>
            ${!t.paid_at ? `<div class="btn-row" style="justify-content:flex-end;margin-top:6px"><button type="button" class="secondary small" data-miedit="${t.id}">Edit</button><button type="button" class="secondary small" data-midel="${t.id}">Delete</button></div>` : ""}
          </div>
        </div>`).join("")}`;
    const find = (id) => rows.find((t) => t.id === id);
    $$("[data-miedit]", box).forEach((b) => (b.onclick = () => {
      const t = find(b.dataset.miedit);
      mi.form = { id: t.id, trip_date: t.trip_date, client_id: t.client_id, place: t.place || "", miles: t.miles, round_trip: t.round_trip, note: t.note || "" };
      renderMileage();
    }));
    $$("[data-midel]", box).forEach((b) => (b.onclick = async () => {
      const t = find(b.dataset.midel);
      if (!(await confirmBox("Delete this trip?", `${t.where}, ${fmtMi(t.total_miles)} miles on ${niceDate(t.trip_date)}.`, "Delete"))) return;
      try { await S.deleteTrip(t.id); toast("Trip deleted."); mi.adminRows = null; renderMileage(); } catch (e) { fail(e); }
    }));
  }

  // ---------- admin: everyone's mileage ----------
  async function renderMileageAdmin(body) {
    const mi = state.mi;
    const a = mi.all;
    body.innerHTML = `
      <div class="card">
        <h2 style="margin-top:0">Rate per mile</h2>
        <p class="small muted" style="margin-top:0">Use the federal (IRS) business rate. It's 72.5¢ for 2026; the IRS posts the new rate each December. A new rate applies to trips saved after you change it. Trips already saved keep their rate.</p>
        <div class="btn-row"><span>$</span><input type="number" id="miRate" step="0.001" min="0" max="5" value="${mi.rate != null ? esc(mi.rate) : ""}" style="max-width:120px"><span class="muted">a mile</span><button type="button" class="secondary" id="miRateSave">Save rate</button></div>
      </div>
      <div class="card">
        <div class="grid4">
          <div class="field"><label for="maFrom">From</label><input type="date" id="maFrom" value="${esc(a.from)}"></div>
          <div class="field"><label for="maTo">To</label><input type="date" id="maTo" value="${esc(a.to)}"></div>
          <div class="field"><label for="maWho">Person</label><select id="maWho"><option value="">Everyone</option>${state.profiles.map((p) => `<option value="${p.id}" ${a.userId === p.id ? "selected" : ""}>${esc(p.full_name || p.email)}</option>`).join("")}</select></div>
          <div class="field"><label for="maPaid">Show</label><select id="maPaid">${[["unpaid", "Not paid yet"], ["paid", "Paid"], ["", "All trips"]].map(([v, l]) => `<option value="${v}" ${a.paid === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        </div>
        <div id="maBody" class="muted">Loading…</div>
      </div>`;
    $("#miRateSave").onclick = async () => {
      const v = $("#miRate").value;
      if (v !== "" && !(Number(v) >= 0 && Number(v) <= 5)) return toast("Enter the rate in dollars, like 0.725.", true);
      try { await S.saveMileageRate(v); mi.rate = v === "" ? null : Number(v); toast("Rate saved."); } catch (e) { fail(e); }
    };
    ["maFrom", "maTo", "maWho", "maPaid"].forEach((id) => ($("#" + id).onchange = () => {
      Object.assign(a, { from: $("#maFrom").value, to: $("#maTo").value, userId: $("#maWho").value, paid: $("#maPaid").value });
      renderMileageAdmin(body);
    }));
    let rows = [];
    try { rows = await S.listTrips({ from: a.from, to: a.to, userId: a.userId || undefined, paid: a.paid || undefined }); } catch (e) { $("#maBody").textContent = S.friendlyError(e); return; }
    const box = $("#maBody");
    if (!box) return;
    box.classList.remove("muted");
    const people = Array.from(new Set(rows.map((t) => t.person_name)));
    const sum = (arr, k) => arr.reduce((n, t) => n + (t[k] || 0), 0);
    box.innerHTML = !rows.length ? `<p class="muted">No trips match.</p>` : `
      <div class="table-wrap"><table>
        <thead><tr><th>Person</th><th style="text-align:right">Trips</th><th style="text-align:right">Miles</th><th style="text-align:right">Amount</th><th style="text-align:right">Not paid yet</th></tr></thead>
        <tbody>${people.map((p) => { const m = rows.filter((t) => t.person_name === p); return `<tr><td>${esc(p)}</td><td style="text-align:right">${m.length}</td><td style="text-align:right">${fmtMi(sum(m, "total_miles"))}</td><td style="text-align:right">${money(sum(m, "amount"))}</td><td style="text-align:right">${money(sum(m.filter((t) => !t.paid_at), "amount"))}</td></tr>`; }).join("")}
          <tr><th>Total</th><th style="text-align:right">${rows.length}</th><th style="text-align:right">${fmtMi(sum(rows, "total_miles"))}</th><th style="text-align:right">${money(sum(rows, "amount"))}</th><th style="text-align:right">${money(sum(rows.filter((t) => !t.paid_at), "amount"))}</th></tr></tbody>
      </table></div>
      <div class="btn-row" style="margin:14px 0">
        <button type="button" id="maExport">Download Excel</button>
        <button type="button" class="secondary" id="maPay" disabled>Mark checked trips paid</button>
        <button type="button" class="secondary" id="maUnpay" disabled>Mark checked trips not paid</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th><input type="checkbox" id="maAll" aria-label="Check all"></th><th>Date</th><th>Person</th><th>Where</th><th style="text-align:right">Miles paid</th><th style="text-align:right">Amount</th><th>Paid</th><th></th></tr></thead>
        <tbody>${rows.map((t) => `<tr>
          <td><input type="checkbox" data-mapick="${t.id}" aria-label="Check this trip"></td>
          <td>${esc(niceDate(t.trip_date))}</td><td>${esc(t.person_name)}</td>
          <td>${esc(t.where)}${t.note ? `<div class="small muted">${esc(t.note)}</div>` : ""}</td>
          <td style="text-align:right">${fmtMi(t.total_miles)}${t.round_trip ? `<div class="small muted">${fmtMi(t.miles)} × 2</div>` : ""}</td>
          <td style="text-align:right">${t.amount != null ? money(t.amount) : "—"}</td>
          <td>${t.paid_at ? esc(niceDate(t.paid_at.slice(0, 10))) : `<span class="badge oneoff">Not yet</span>`}</td>
          <td><button type="button" class="secondary small" data-madel="${t.id}">Delete</button></td>
        </tr>`).join("")}</tbody>
      </table></div>`;
    if (!rows.length) return;
    const picked = () => $$("[data-mapick]", box).filter((c) => c.checked).map((c) => c.dataset.mapick);
    const sync = () => { const n = picked().length; $("#maPay").disabled = !n; $("#maUnpay").disabled = !n; $("#maPay").textContent = n ? `Mark ${n} paid` : "Mark checked trips paid"; };
    $$("[data-mapick]", box).forEach((c) => (c.onchange = sync));
    $("#maAll").onchange = (e) => { $$("[data-mapick]", box).forEach((c) => (c.checked = e.target.checked)); sync(); };
    $("#maExport").onclick = () => Exports.exportMileage(rows, { from: a.from, to: a.to, title: "Mileage" }).catch(fail);
    const mark = async (paid) => {
      const ids = picked();
      const amt = sum(rows.filter((t) => ids.includes(t.id)), "amount");
      if (!(await confirmBox(paid ? "Mark these trips paid?" : "Mark these trips not paid?", `${ids.length} trip${ids.length === 1 ? "" : "s"}, ${money(amt)}.${paid ? " People can't change a trip once it's paid." : ""}`, paid ? "Mark paid" : "Mark not paid"))) return;
      try { await S.markTripsPaid(ids, paid); toast("Updated."); renderMileageAdmin(body); } catch (e) { fail(e); }
    };
    $("#maPay").onclick = () => mark(true);
    $("#maUnpay").onclick = () => mark(false);
    $$("[data-madel]", box).forEach((b) => (b.onclick = async () => {
      const t = rows.find((x) => x.id === b.dataset.madel);
      if (!(await confirmBox("Delete this trip?", `${t.person_name}: ${t.where}, ${fmtMi(t.total_miles)} miles on ${niceDate(t.trip_date)}. This can't be undone.`, "Delete"))) return;
      try { await S.deleteTrip(t.id); toast("Trip deleted."); renderMileageAdmin(body); } catch (e) { fail(e); }
    }));
  }

  async function startApp() {
    try {
      state.me = await S.getCurrentProfile();
    } catch (e) { fail(e); state.me = null; }
    if (!state.me) return renderSignIn();
    if (!state.me.active) { await S.signOut(); return renderSignIn("Your account is turned off. Contact an admin."); }
    if (state.me.needs_password) return renderSetPassword();
    try {
      state.lists = await S.loadLists();
      state.profiles = isAdmin() ? await S.listProfiles() : [state.me];
    } catch (e) { fail(e); }
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#demoBanner").classList.toggle("hidden", S.mode !== "demo");
    $("#whoName").textContent = state.me.email || state.me.full_name;
    $("#whoRole").textContent = roleLabel(state.me.role);
    state.form = null;
    // Links from the other app can open a page directly, like time-tracker/#people
    const m = location.hash.match(/^#([a-z]+)$/);
    if (m && navItems().some((i) => i.id === m[1])) { state.view = m[1]; history.replaceState(null, "", location.pathname + location.search); }
    // From the receipts email: #receipt=<id>, or #receipt=<id>&complete=1 for its Mark complete button
    const rm = location.hash.match(/^#receipt=([0-9a-f-]{36})(&complete=1)?$/i);
    if (rm) { history.replaceState(null, "", location.pathname + location.search); state.view = "receipts"; }
    go(state.view);
    if (rm && isAdmin()) openReceiptFromLink(rm[1], !!rm[2]);
  }
  // A receipt link opened while the app is already open in this tab
  window.addEventListener("hashchange", () => {
    const rm = location.hash.match(/^#receipt=([0-9a-f-]{36})(&complete=1)?$/i);
    if (!rm || !state.me || $("#appView").classList.contains("hidden")) return;
    history.replaceState(null, "", location.pathname + location.search);
    if (!isAdmin()) return;
    go("receipts");
    openReceiptFromLink(rm[1], !!rm[2]);
  });

  // =====================================================================
  // Log time (TT-03 to TT-08, TT-13 to TT-15)
  // =====================================================================
  function blankForm() {
    return {
      id: null, user_id: state.me.id, client_id: null, property: "", entry_date: today(), hours: 0,
      service_type_id: "", description: "", site_minimum_amount: "", origination: false, materials: [], clock_id: null,
    };
  }
  const activeServices = () => state.lists.serviceTypes.filter((s) => s.active);
  // Services naming a person go only to that person; the rest go to everyone
  function servicesFor(userId) {
    const p = state.profiles.find((x) => x.id === userId) || state.me;
    const names = [p.full_name, p.qb_name].filter(Boolean).map((n) => n.toLowerCase().trim());
    const first = (n) => n.split(/\s+/)[0];
    const isMine = (s) => { const f = s.for_person.toLowerCase().trim(); return names.some((n) => n === f || first(n) === first(f)); };
    const list = activeServices();
    return { mine: list.filter((s) => s.for_person && isMine(s)), everyone: list.filter((s) => !s.for_person) };
  }
  const activeMaterials = () => state.lists.materials.filter((m) => m.active);

  async function renderLog() {
    const el = $("#view-log");
    if (!state.form) state.form = blankForm();
    const f = state.form;
    const editing = !!f.id;
    const client = clientById(f.client_id);
    const { mine, everyone } = servicesFor(f.user_id);
    const services = mine.concat(everyone);
    if (!f.id && !f.service_type_id && mine.length === 1) f.service_type_id = mine[0].id; // their only service is picked for them
    const svcOpt = (s) => `<option value="${s.id}" ${String(s.id) === String(f.service_type_id) ? "selected" : ""}>${esc(s.name)}${s.billable ? "" : " (non-billable)"}</option>`;
    const forOther = isAdmin() && f.user_id !== state.me.id;
    const hasMic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

    el.innerHTML = `
      <div class="page-head">
        <div><p class="eyebrow">${editing ? "Edit entry" : "New entry"}</p><h1>${editing ? "Edit time" : "Log time"}</h1></div>
      </div>
      ${!editing && clockOn() ? `<div class="card clock-card" id="clockCard"><p class="muted">Loading your clock…</p></div>` : ""}
      <div class="card${f.clock_id && !editing ? " finishing" : ""}" id="entryCard">
        ${f.clock_id && !editing ? `<div class="finish-note" id="finishNote"><strong>Finish your clocked time.</strong> ${fmtH(f.hours)} hours are filled in. Pick the client and service, add a description, then tap <strong>Save entry</strong>. Until you save, it isn't logged.</div>` : ""}
        ${editing && forOther ? `<p class="small muted">Editing ${esc(personName(f.user_id))}'s entry. Your change is saved in the entry's history.</p>` : ""}
        ${isAdmin() && !editing ? `
          <div class="field"><label for="fUser">Logging time for</label>
            <select id="fUser">${state.profiles.filter((p) => p.active).map((p) => `<option value="${esc(p.id)}" ${p.id === f.user_id ? "selected" : ""}>${esc(p.full_name || p.email)}${p.id === state.me.id ? " (me)" : ""}</option>`).join("")}</select>
          </div>` : ""}
        <div class="field" id="clientField">
          <label for="fClient">Client <span class="req">*</span></label>
          ${client ? `<div class="chosen"><span>${esc(client.name)}${client.one_off ? ' <span class="badge oneoff">One-off</span>' : ""}</span><button type="button" class="ghost small" id="changeClient">Change</button></div>` :
            `<input id="fClient" type="search" placeholder="Type 2 or more letters" autocomplete="off" aria-autocomplete="list">
             <div id="clientResults" class="results hidden" role="listbox"></div>`}
        </div>
        <div class="grid2">
          <div class="field"><label for="fProperty">Property</label>
            <input id="fProperty" list="propertyList" value="${esc(f.property)}" placeholder="Optional">
            <datalist id="propertyList">${(client ? client.properties : []).map((p) => `<option value="${esc(p)}">`).join("")}</datalist>
          </div>
          <div class="field"><label for="fDate">Date <span class="req">*</span></label><input id="fDate" type="date" value="${esc(f.entry_date)}"></div>
        </div>
        <div class="grid2">
          <div class="field"><label for="fHours">Hours <span class="req">*</span></label>
            <div class="stepper">
              <button type="button" id="hMinus" aria-label="Less time">−</button>
              <input id="fHours" inputmode="decimal" value="${fmtH(f.hours)}" aria-describedby="hoursHint">
              <button type="button" id="hPlus" aria-label="More time">+</button>
            </div>
            <div id="hoursHint" class="hint">Quarter hours: .25, .50, .75</div>
            <div id="hoursErr" class="error-text"></div>
          </div>
          ${services.length ? `
          <div class="field"><label for="fService">Service <span class="req">*</span></label>
            <select id="fService"><option value="">Choose…</option>${mine.length ? `<optgroup label="${esc(personName(f.user_id) === "Someone" ? "Yours" : "For " + personName(f.user_id))}">${mine.map(svcOpt).join("")}</optgroup><optgroup label="Everyone">${everyone.map(svcOpt).join("")}</optgroup>` : everyone.map(svcOpt).join("")}</select>
            <div class="hint" id="serviceHint"></div>
          </div>` : ""}
        </div>
        <div class="field"><label for="fDesc">Description <span class="req">*</span></label>
          <div class="with-mic">
            <textarea id="fDesc" maxlength="500" placeholder="What work was done?">${esc(f.description)}</textarea>
            ${hasMic ? `<button type="button" class="mic" id="micBtn" title="Dictate" aria-label="Dictate description">🎤</button>` : ""}
          </div>
          <div class="hint"><span id="descCount">${f.description.length}</span>/500</div>
        </div>
        <div class="field">
          ${(() => { const minOn = f.site_min_on != null ? f.site_min_on : f.site_minimum_amount !== "" && f.site_minimum_amount != null; return `
          <label class="check" style="margin-bottom:8px"><input type="checkbox" id="fSiteMinOn" ${minOn ? "checked" : ""}> Was there a site visit minimum?</label>
          <div class="grid2" id="siteMinBox" style="margin-bottom:10px;margin-left:26px"${minOn ? "" : " hidden"}><div><label for="fSiteMinAmt">Site minimum amount ($)</label>
            <input id="fSiteMinAmt" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(f.site_minimum_amount)}"></div></div>`; })()}
          <label class="check"><input type="checkbox" id="fOrig" ${f.origination ? "checked" : ""}> Is this origination work? <span class="muted small" style="font-weight:400">(new work I brought in)</span></label>
        </div>
        <div class="field">
          <label>Materials <span class="muted small" style="font-weight:400">(optional)</span></label>
          <div id="matRows"></div>
          <datalist id="materialList">${activeMaterials().map((m) => `<option value="${esc(m.name)}" label="per ${esc(m.unit || "each")}${m.price != null ? " · $" + Number(m.price).toFixed(2) : ""}">`).join("")}</datalist>
          <button type="button" class="secondary small" id="addMat">+ Add material</button>
        </div>
        <div id="formErr" class="error-text" style="margin-bottom:10px"></div>
        <div class="btn-row">
          <button type="button" id="saveEntry">${editing ? "Save changes" : "Save entry"}</button>
          ${editing ? `<button type="button" class="secondary" id="cancelEdit">Cancel</button>` : `<button type="button" class="secondary" id="clearForm">Clear</button>`}
        </div>
      </div>
      ${editing ? "" : `<div class="card"><h2>Today</h2><div id="todayList" class="muted">Loading…</div></div>
      <details class="card history" id="pastCard"${localStorage.getItem("hh_past_open") === "1" ? " open" : ""}>
        <summary><h2 style="display:inline;margin:0">My earlier entries</h2> <span class="small muted" id="pastHint">tap to open</span></summary>
        <div id="pastList" class="muted" style="margin-top:12px">Loading…</div>
      </details>`}
    `;

    // Who (admin)
    const fUser = $("#fUser");
    if (fUser) fUser.onchange = () => { readForm(); f.user_id = fUser.value; f.service_type_id = ""; renderLog(); }; // their own services

    // Client search
    if (client) {
      $("#changeClient").onclick = () => { readForm(); f.client_id = null; renderLog().then(() => $("#fClient").focus()); };
    } else {
      setupClientSearch();
    }

    // Hours
    const hoursInput = $("#fHours");
    const step = (d) => {
      let v = parseFloat(hoursInput.value);
      if (isNaN(v)) v = 0;
      v = Math.round(v * 4) / 4 + d;
      v = Math.min(24, Math.max(0, v));
      hoursInput.value = fmtH(v);
      $("#hoursErr").textContent = "";
    };
    $("#hMinus").onclick = () => step(-0.25);
    $("#hPlus").onclick = () => step(0.25);
    // Starts at 0, so only complain on leaving the box once something other than 0 is typed
    hoursInput.onblur = () => { if (parseFloat(hoursInput.value) !== 0) validateHours(true); };

    // Service hint
    const svc = $("#fService");
    const showHint = () => { const s = services.find((x) => String(x.id) === svc.value); $("#serviceHint").textContent = s && s.help_text ? s.help_text : ""; };
    if (svc) { svc.onchange = showHint; showHint(); }

    // Description
    const desc = $("#fDesc");
    desc.oninput = () => { $("#descCount").textContent = desc.value.length; };
    if (hasMic) setupDictation($("#micBtn"), desc);

    // Site minimum: the amount box shows only when the box is ticked
    $("#fSiteMinOn").onchange = () => {
      const on = $("#fSiteMinOn").checked;
      f.site_min_on = on;
      $("#siteMinBox").hidden = !on;
      if (on) $("#fSiteMinAmt").focus();
    };

    // Materials
    renderMaterialRows();
    $("#addMat").onclick = () => { readForm(); f.materials.push({ name: "", quantity: 1, unit: "", material_id: null }); renderMaterialRows(); const rows = $$(".mat-row input.mat-name"); rows[rows.length - 1].focus(); };

    $("#saveEntry").onclick = saveEntry;
    if (editing) $("#cancelEdit").onclick = () => { state.form = null; go(state.returnView || "mytime"); };
    else $("#clearForm").onclick = () => { state.form = blankForm(); renderLog(); renderClockNag(); };

    if (!editing) renderTodayList();
    if (!editing && clockOn()) renderClockCard();
  }

  // =====================================================================
  // Clock in and out (for people with the clock turned on under People)
  // =====================================================================
  const clockOn = () => !!state.me; // everyone has the clock
  const clockMins = (c, now = Date.now()) => Math.max(0, Math.round(((c.clock_out ? Date.parse(c.clock_out) : now) - Date.parse(c.clock_in)) / 60000));
  const hm = (mins) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
  const hms = (c) => { const s = Math.max(0, Math.floor((Date.now() - Date.parse(c.clock_in)) / 1000)); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  const clockTime = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dayStartIso = (ymd) => new Date(`${ymd}T00:00:00`).toISOString();
  // Hours for a time entry: nearest quarter hour, at least 0.25
  const quarterHours = (mins) => Math.min(24, Math.max(0.25, Math.round(mins / 15) / 4));

  async function renderClockCard() {
    const box = $("#clockCard");
    if (!box) return;
    clearInterval(state.clockTimer);
    try {
      await stopForgottenClocks(true);
      const [open, todayRows] = await Promise.all([S.openClock(state.me.id), S.listClock({ userId: state.me.id, from: dayStartIso(today()) })]);
      if (!$("#clockCard")) return;
      const doneToday = todayRows.filter((c) => c.clock_out).reduce((m, c) => m + clockMins(c), 0);
      const last = state.clockJustOut;
      if (open) {
        box.innerHTML = `
          <div class="clock-row">
            <div><p class="eyebrow">Clocked in</p><div class="clock-live" id="clockLive">${hms(open)}</div>
              <div class="small muted">Since ${esc(clockTime(open.clock_in))}${localDay(open.clock_in) !== today() ? ` on ${esc(niceDate(localDay(open.clock_in)))}` : ""} · Today so far <span id="clockToday">${hm(doneToday + clockMins(open))}</span></div></div>
            <button type="button" class="clock-btn out" id="clockOut">Clock out</button>
          </div>`;
        state.clockTimer = setInterval(() => {
          if (!$("#clockLive")) return clearInterval(state.clockTimer);
          // Past the limit: the clock stops by itself and asks for the real time
          if (state.clockMax && clockMins(open) >= state.clockMax * 60) { clearInterval(state.clockTimer); renderClockCard(); renderClockNag(); return; }
          $("#clockLive").textContent = hms(open);
          $("#clockToday").textContent = hm(doneToday + clockMins(open));
        }, 1000);
        $("#clockOut").onclick = async (e) => {
          e.target.disabled = true;
          try {
            const row = await S.saveClock({ ...open, clock_out: new Date().toISOString() });
            // The hours go straight into the form below; the person picks the client, service and description
            readForm();
            const f = state.form;
            if (!f.id) {
              f.user_id = state.me.id;
              f.hours = quarterHours(clockMins(row));
              f.entry_date = localDay(row.clock_in);
              f.clock_id = row.id;
            }
            state.clockJustOut = row;
            await renderLog();
            renderClockNag();
            finishPrompt(row);
          } catch (err) { e.target.disabled = false; fail(err); }
        };
      } else {
        box.innerHTML = `
          <div class="clock-row">
            <div><p class="eyebrow">Clocked out</p><div class="clock-live">${hm(doneToday)}</div><div class="small muted">Clocked today</div></div>
            <button type="button" class="clock-btn" id="clockIn">Clock in</button>
          </div>
          <p class="small muted" style="margin:8px 0 0">Clock in when you start a task or get to a property. When you clock out, the hours fill in below for you.${state.clockMax ? ` If you forget to clock out, the clock stops by itself after ${+state.clockMax} hours and asks you for the real time.` : ""}</p>
          ${last ? `<div class="clock-last"><span>Last stretch: ${esc(clockTime(last.clock_in))} to ${esc(clockTime(last.clock_out))}, ${hm(clockMins(last))} (${fmtH(quarterHours(clockMins(last)))} h)</span>
            <button type="button" class="secondary small" id="clockLog">Fill in these hours again</button></div>` : ""}`;
        $("#clockIn").onclick = async (e) => {
          e.target.disabled = true;
          try { await S.clockIn(state.me.id); state.clockJustOut = null; toast("Clocked in."); renderClockCard(); }
          catch (err) { e.target.disabled = false; fail(err); }
        };
        if (last) $("#clockLog").onclick = () => {
          readForm();
          const f = state.form;
          f.user_id = state.me.id;
          f.hours = quarterHours(clockMins(last));
          f.entry_date = localDay(last.clock_in);
          f.clock_id = last.id;
          state.clockJustOut = null;
          renderLog().then(() => { toast("Hours filled in. Pick the client and save."); const c = $("#fClient"); if (c) c.focus(); });
        };
      }
    } catch (e) { box.innerHTML = `<p class="muted">${esc(S.friendlyError(e))}</p>`; }
  }

  // ---------- Clocked time that hasn't been logged yet ----------
  // Hours still to log from one stretch (nearest quarter hour, less what's already saved as entries)
  const clockLeft = (c) => (c.clock_out && !c.skipped ? Math.max(0, quarterHours(clockMins(c)) - Number(c.logged_hours || 0)) : 0);
  // Stopped by the app because the person forgot to clock out, and not checked yet
  const needsCheck = (c) => !!(c.auto_closed && c.clock_out && !c.skipped);
  // Forgotten clocks (supabase/16_auto_clock_out.sql): stop any clock running past the limit.
  // Checked at most once a minute unless forced.
  function stopForgottenClocks(force) {
    // A check already running or just done is shared, so the clock card and the reminder agree
    if (state.clockCheck && (state.clockCheck.running || (!force && Date.now() - state.clockCheck.at < 60000))) return state.clockCheck.promise;
    const check = { at: Date.now(), running: true };
    check.promise = (async () => {
      try {
        if (state.clockMax === undefined) state.clockMax = await S.clockMaxHours();
        if (state.clockMax) await S.closeForgottenClocks();
      } catch (e) { /* not set up yet */ }
      check.running = false;
    })();
    state.clockCheck = check;
    return check.promise;
  }
  const stretchText = (c) => `${niceDate(localDay(c.clock_in))}, ${clockTime(c.clock_in)} to ${clockTime(c.clock_out)}`;
  async function unloggedStretches(userId) {
    const rows = await S.listClock({ userId, from: dayStartIso(addDays(today(), -30)) });
    return rows.filter((c) => clockLeft(c) >= 0.25 || needsCheck(c)).sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1));
  }
  function logStretch(c) {
    if (needsCheck(c)) return reviewAutoClock(c);
    state.form = Object.assign(blankForm(), { user_id: state.me.id, hours: clockLeft(c), entry_date: localDay(c.clock_in), clock_id: c.id });
    if (state.view === "log") { renderLog().then(() => { renderClockNag(); focusClient(); }); }
    else { go("log"); focusClient(); }
  }
  function focusClient() {
    setTimeout(() => { const c = $("#fClient") || $("#entryCard"); if (c) { c.scrollIntoView({ behavior: "smooth", block: "center" }); if (c.focus) c.focus({ preventScroll: true }); } }, 50);
  }
  async function skipStretch(c) {
    if (!(await confirmBox("Not work time?", `${stretchText(c)} won't be logged and this reminder goes away. Use this only for time that shouldn't be on a time entry.`, "It's not work time"))) return;
    try {
      await S.markClockLogged(c.id, { skipped: true });
      if (state.form && state.form.clock_id === c.id) { state.form.clock_id = null; if (state.view === "log") renderLog(); }
      toast("Reminder cleared.");
      renderClockNag();
    } catch (e) { fail(e); }
  }
  // The pink bar at the top of every page until each clocked stretch is logged
  async function renderClockNag() {
    const box = $("#clockNag");
    if (!box || !state.me) return;
    try {
      await stopForgottenClocks();
      const formId = state.view === "log" && state.form && !state.form.id ? state.form.clock_id : null;
      const rows = (await unloggedStretches(state.me.id)).filter((c) => c.id !== formId || needsCheck(c));
      if (!rows.length) { box.className = "clock-nag hidden"; box.innerHTML = ""; return; }
      const forgot = rows.filter(needsCheck);
      box.className = "clock-nag";
      box.innerHTML = `<div class="nag-head"><strong>${forgot.length ? (forgot.length === 1 ? "You forgot to clock out, so the app stopped your clock" : `You forgot to clock out ${forgot.length} times, so the app stopped your clock`) : rows.length === 1 ? "You have clocked time that isn't logged yet" : `You have ${rows.length} clocked stretches that aren't logged yet`}</strong>
          <span class="small">${forgot.length ? "Check when you really stopped working, then log the hours. " : ""}Your hours only count once they're saved as a time entry.</span></div>
        ${rows.map((c) => needsCheck(c)
          ? `<div class="nag-row"><span>${esc(stretchText(c))} · <strong>stopped automatically</strong>, check the time</span>
          <span class="btn-row"><button type="button" class="small" data-nag-log="${esc(c.id)}">Check the time</button><button type="button" class="ghost small" data-nag-skip="${esc(c.id)}">Not work time</button></span></div>`
          : `<div class="nag-row"><span>${esc(stretchText(c))} · <strong>${fmtH(clockLeft(c))} h</strong> to log</span>
          <span class="btn-row"><button type="button" class="small" data-nag-log="${esc(c.id)}">Log it now</button><button type="button" class="ghost small" data-nag-skip="${esc(c.id)}">Not work time</button></span></div>`).join("")}`;
      $$("[data-nag-log]", box).forEach((b) => (b.onclick = () => logStretch(rows.find((c) => c.id === b.dataset.nagLog))));
      $$("[data-nag-skip]", box).forEach((b) => (b.onclick = () => skipStretch(rows.find((c) => c.id === b.dataset.nagSkip))));
      // Once per visit, ask right away about a clock the app stopped
      if (forgot.length && !state.autoAsked && !$("#modalRoot").innerHTML) { state.autoAsked = true; reviewAutoClock(forgot[0]); }
    } catch (e) { box.className = "clock-nag hidden"; }
  }
  // A clock the app stopped by itself: ask when the person really stopped, then log the hours
  function reviewAutoClock(c) {
    const hhmm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const day = localDay(c.clock_in);
    const ran = String(Math.round(clockMins(c) / 6) / 10);
    modal(`<h2>You forgot to clock out</h2>
      <p>Your clock was still running from <strong>${esc(clockTime(c.clock_in))} on ${esc(niceDate(day))}</strong>, so the app stopped it after ${ran} hours, at ${esc(clockTime(c.clock_out))}. <strong>When did you actually stop working?</strong></p>
      <div class="grid2">
        <div class="field"><label for="arOut">I stopped working at</label><input type="time" id="arOut" value="${hhmm(c.clock_out)}"></div>
        <div class="field"><label for="arNote">Note (optional)</label><input id="arNote" maxlength="200" value="${esc(c.note || "Forgot to clock out")}"></div>
      </div>
      <p class="small muted">If you stopped after midnight, the time counts on the next day. Your hours aren't logged until you save the entry on the next screen.</p>
      <p class="error-text" id="arErr"></p>
      <div class="btn-row" style="justify-content:space-between">
        <button type="button" class="ghost" id="arSkip">Not work time</button>
        <span class="btn-row"><button type="button" class="secondary" id="arLater">Later</button><button type="button" id="arSave">Save and log my hours</button></span>
      </div>`, (m, close) => {
      $("#arLater", m).onclick = close;
      $("#arSkip", m).onclick = () => { close(); skipStretch(c); };
      $("#arSave", m).onclick = async (e) => {
        const t = $("#arOut", m).value;
        if (!t) { $("#arErr", m).textContent = "Please enter the time you stopped working."; return; }
        let o = new Date(`${day}T${t}:00`);
        if (o <= new Date(c.clock_in)) o = new Date(o.getTime() + 86400000);
        e.target.disabled = true;
        try {
          const row = await S.saveClock({ id: c.id, user_id: c.user_id, clock_in: c.clock_in, clock_out: o.toISOString(), note: $("#arNote", m).value.trim(), auto_closed: false });
          close();
          if (clockLeft(row) >= 0.25) { toast(`Clock out set to ${clockTime(row.clock_out)}. Now pick the client and save.`); logStretch(row); }
          else { toast("Clock out time saved."); renderClockNag(); }
          if (state.view === "mytime") renderMyTime();
        } catch (err) { e.target.disabled = false; $("#arErr", m).textContent = S.friendlyError(err); }
      };
    });
  }
  // Right after clocking out: a box that has to be answered
  function finishPrompt(row) {
    const hrs = fmtH(quarterHours(clockMins(row)));
    modal(`<h2>Clocked out: ${esc(hm(clockMins(row)))}</h2>
      <p><strong>Your hours aren't logged yet.</strong> ${hrs} hours are filled in on Log time. Pick the client and service, add a description of the work, and tap <strong>Save entry</strong>.</p>
      <p class="small muted">If you leave without saving, a reminder stays at the top of the app until you log it.</p>
      <div class="btn-row"><button type="button" id="fpGo">Finish my entry</button></div>`, (m, close) => {
      $("#fpGo", m).onclick = () => { close(); focusClient(); };
    });
  }
  // Warn before closing the app with clocked hours filled in but not saved
  window.addEventListener("beforeunload", (e) => {
    const f = state.form;
    if (f && f.clock_id && !f.id && state.view === "log") { e.preventDefault(); e.returnValue = ""; }
  });

  // Clock history on My time
  async function renderClockHistory(ws, we) {
    const box = $("#clockHist");
    if (!box) return;
    try {
      const rows = await S.listClock({ userId: state.me.id, from: dayStartIso(ws), to: dayStartIso(addDays(we, 1)) });
      if (!$("#clockHist")) return;
      const total = rows.reduce((m, c) => m + clockMins(c), 0);
      const todayM = rows.filter((c) => localDay(c.clock_in) === today()).reduce((m, c) => m + clockMins(c), 0);
      let html = `<div class="clock-head"><div><h2>Clock in and out</h2>
          <div class="small muted">Today ${hm(todayM)} · This week ${hm(total)}</div></div>
          <button type="button" class="secondary small" id="clockAdd">Add a missed punch</button></div>`;
      if (!rows.length) html += `<p class="muted">No clock punches this week.</p>`;
      for (let i = 0; i < 7; i++) {
        const d = addDays(ws, i);
        const dayRows = rows.filter((c) => localDay(c.clock_in) === d).sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1));
        if (!dayRows.length) continue;
        html += `<div class="day"><div class="day-head"><h3>${esc(niceDate(d))}</h3><span class="hrs">${hm(dayRows.reduce((m, c) => m + clockMins(c), 0))}</span></div>
          ${dayRows.map((c) => `<div class="clock-punch"><span>${esc(clockTime(c.clock_in))} to ${c.clock_out ? esc(clockTime(c.clock_out)) : "<strong>now</strong>"}${c.note ? ` <span class="muted">· ${esc(c.note)}</span>` : ""}${needsCheck(c) ? ` <button type="button" class="nag-chip" data-clklog="${esc(c.id)}">Stopped automatically · check the time</button>` : clockLeft(c) >= 0.25 ? ` <button type="button" class="nag-chip" data-clklog="${esc(c.id)}">${fmtH(clockLeft(c))} h not logged</button>` : ""}</span>
            <span><span class="hrs">${hm(clockMins(c))}</span> <button type="button" class="ghost small" data-clk="${esc(c.id)}">Edit</button></span></div>`).join("")}</div>`;
      }
      box.innerHTML = html;
      $("#clockAdd").onclick = () => clockModal(null, () => renderClockHistory(ws, we));
      $$("[data-clk]", box).forEach((b) => { b.onclick = () => clockModal(rows.find((c) => c.id === b.dataset.clk), () => { renderClockHistory(ws, we); renderClockNag(); }); });
      $$("[data-clklog]", box).forEach((b) => { b.onclick = () => logStretch(rows.find((c) => c.id === b.dataset.clklog)); });
    } catch (e) { box.innerHTML = `<p class="muted">${esc(S.friendlyError(e))}</p>`; }
  }

  function clockModal(c, after) {
    const hhmm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const isNew = !c;
    const day = c ? localDay(c.clock_in) : today();
    modal(`<h2>${isNew ? "Add a missed punch" : "Fix a punch"}</h2>
      <div class="grid4">
        <div class="field"><label for="ckDay">Date</label><input type="date" id="ckDay" value="${esc(day)}"></div>
        <div class="field"><label for="ckIn">Clock in</label><input type="time" id="ckIn" value="${c ? hhmm(c.clock_in) : ""}"></div>
        <div class="field"><label for="ckOut">Clock out</label><input type="time" id="ckOut" value="${c && c.clock_out ? hhmm(c.clock_out) : ""}"></div>
      </div>
      <div class="field"><label for="ckNote">Note (optional)</label><input id="ckNote" maxlength="200" value="${esc(c && c.note ? c.note : "")}" placeholder="For example, forgot to clock out"></div>
      <p class="small muted">Leave Clock out empty to stay clocked in. If you clocked out after midnight, the out time counts on the next day.</p>
      <p class="error-text" id="ckErr"></p>
      <div class="btn-row" style="justify-content:space-between">
        ${isNew ? "<span></span>" : `<button type="button" class="ghost" id="ckDel">Delete</button>`}
        <span class="btn-row"><button type="button" class="secondary" id="ckCancel">Cancel</button><button type="button" id="ckSave">Save</button></span>
      </div>`, (m, close) => {
      $("#ckCancel", m).onclick = close;
      $("#ckSave", m).onclick = async () => {
        const d = $("#ckDay", m).value, tin = $("#ckIn", m).value, tout = $("#ckOut", m).value;
        if (!d || !tin) { $("#ckErr", m).textContent = "Please enter the date and the clock in time."; return; }
        const inIso = new Date(`${d}T${tin}:00`).toISOString();
        let outIso = null;
        if (tout) { let o = new Date(`${d}T${tout}:00`); if (o <= new Date(inIso)) o = new Date(o.getTime() + 86400000); outIso = o.toISOString(); }
        try {
          await S.saveClock({ id: c ? c.id : null, user_id: c ? c.user_id : state.me.id, clock_in: inIso, clock_out: outIso, note: $("#ckNote", m).value.trim(), ...(c && c.auto_closed ? { auto_closed: false } : {}) });
          close(); toast("Saved."); after();
        } catch (e) { $("#ckErr", m).textContent = S.friendlyError(e); }
      };
      if (!isNew) $("#ckDel", m).onclick = async () => {
        if (!(await confirmBox("Delete this punch?", "It comes off your clock history.", "Delete"))) return;
        try { await S.deleteClock(c.id); toast("Deleted."); after(); } catch (e) { fail(e); }
      };
    });
  }

  function validateHours(show) {
    const raw = $("#fHours").value.trim();
    const v = parseFloat(raw);
    let msg = "";
    if (raw === "" || isNaN(v)) msg = "Enter the hours worked.";
    else if (v <= 0) msg = "Enter the hours worked. An entry can't be 0 hours.";
    else if (v > 24) msg = "Hours can't be more than 24.";
    else if (Math.round(v * 4) !== v * 4) msg = "Please use quarter hours: .25, .50 or .75.";
    if (show) $("#hoursErr").textContent = msg;
    return msg ? null : v;
  }

  function setupClientSearch() {
    const input = $("#fClient");
    const box = $("#clientResults");
    let focusIdx = -1;
    let recent = [];
    const since = addDays(today(), -14);
    S.listEntries({ userId: state.form.user_id, since }).then((rows) => {
      const seen = new Set();
      rows.forEach((e) => { if (!seen.has(e.client_id) && seen.size < 5) seen.add(e.client_id); });
      recent = Array.from(seen).map(clientById).filter((c) => c && c.active);
      if (document.activeElement === input && input.value.trim().length < 2) draw();
    }).catch(() => {});

    function pick(id) {
      readForm();
      state.form.client_id = Number(id);
      const c = clientById(id);
      if (c && c.properties && c.properties.length === 1 && !state.form.property) state.form.property = c.properties[0];
      input.blur();
      setTimeout(renderLog, 0); // redraw after the browser finishes the click
    }
    function draw() {
      const q = input.value.trim().toLowerCase();
      let html = "";
      const mineAdmin = adminClientFor(state.form.user_id);
      const adminBtn = mineAdmin ? `<button type="button" role="option" data-id="${mineAdmin.id}">${esc(mineAdmin.name)} <span class="muted small">· Harmony admin time</span></button>` : "";
      if (q.length < 2) {
        const rec = recent.filter((c) => !isAdminClient(c));
        html = (adminBtn ? `<div class="group">Admin</div>${adminBtn}` : "") +
          (rec.length ? `<div class="group">Recent clients</div>` + rec.map((c) => `<button type="button" role="option" data-id="${c.id}">${esc(c.name)}${c.one_off ? ' <span class="badge oneoff">One-off</span>' : ""}</button>`).join("") : "") ||
          `<div class="none">Type 2 or more letters to search.</div>`;
        if (!rec.length && adminBtn) html += `<div class="none">Type 2 or more letters to search clients.</div>`;
      } else {
        const matches = state.lists.clients.filter((c) => c.active && (!isAdminClient(c) || isAdmin() || (mineAdmin && c.id === mineAdmin.id)) && (c.name.toLowerCase().includes(q) || (c.properties || []).some((p) => p.toLowerCase().includes(q)) || (c.qb_name || "").toLowerCase().includes(q)));
        html = matches.length
          ? matches.slice(0, 40).map((c) => `<button type="button" role="option" data-id="${c.id}">${esc(c.name)}${c.one_off ? ' <span class="badge oneoff">One-off</span>' : ""}${c.properties && c.properties.length && c.properties[0] !== c.name ? ` <span class="muted small">· ${esc(c.properties.join(", "))}</span>` : ""}</button>`).join("")
          : `<div class="none">No client found</div>`;
      }
      box.innerHTML = html;
      box.classList.remove("hidden");
      focusIdx = -1;
      $$("button", box).forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); pick(b.dataset.id); }));
    }
    input.addEventListener("focus", draw);
    input.addEventListener("input", draw);
    input.addEventListener("blur", () => setTimeout(() => box.classList.add("hidden"), 150));
    input.addEventListener("keydown", (e) => {
      const opts = $$("button", box);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!opts.length) return;
        focusIdx = (focusIdx + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length;
        opts.forEach((o, i) => o.classList.toggle("focus", i === focusIdx));
        opts[focusIdx].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        const o = opts[focusIdx >= 0 ? focusIdx : 0];
        if (o && input.value.trim().length >= 2) pick(o.dataset.id);
        else if (o && focusIdx >= 0) pick(o.dataset.id);
      }
    });
  }

  function setupDictation(btn, field) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    btn.onclick = () => {
      if (rec) { rec.stop(); return; }
      if (!navigator.onLine) toast("Dictation may not work without signal on some phones.");
      rec = new Rec();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.continuous = true;
      const start = field.value;
      let said = "";
      rec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) said += ev.results[i][0].transcript;
        field.value = (start ? start.replace(/\s*$/, " ") : "") + said.trim();
        field.value = field.value.slice(0, 500);
        field.dispatchEvent(new Event("input"));
      };
      rec.onerror = (ev) => { if (ev.error !== "no-speech" && ev.error !== "aborted") toast("Dictation isn't available right now (" + ev.error + ").", true); };
      rec.onend = () => { rec = null; btn.classList.remove("listening"); };
      btn.classList.add("listening");
      rec.start();
    };
  }

  // Units people can pick for a material that isn't on the price list yet
  const MATERIAL_UNITS = ["tbsp", "tsp", "cup", "oz", "fl oz", "lb", "gallon", "quart", "ft", "yard", "each", "bag", "lid"];
  function unitLabel(known, m) {
    if (known) return `<b>${esc(known.unit || "each")}</b>${known.price != null ? `<br><span class="muted">$${Number(known.price).toFixed(2)} / ${esc(known.unit || "each")}</span>` : ""}`;
    if (m && m.name) {
      const cur = m.unit || "";
      const opts = MATERIAL_UNITS.includes(cur) || !cur ? MATERIAL_UNITS : [cur, ...MATERIAL_UNITS];
      return `<select class="mat-unit" aria-label="Unit"><option value="">Unit…</option>${opts.map((u) => `<option value="${esc(u)}"${u === cur ? " selected" : ""}>${esc(u)}</option>`).join("")}</select><span class="badge new">New</span>`;
    }
    return '<span class="muted">unit</span>';
  }
  function renderMaterialRows() {
    const box = $("#matRows");
    const f = state.form;
    box.innerHTML = f.materials.map((m, i) => {
      const known = state.lists.materials.find((x) => x.name.toLowerCase() === (m.name || "").toLowerCase());
      return `<div class="mat-row" data-i="${i}">
        <input class="mat-name" list="materialList" placeholder="Search or type a material" value="${esc(m.name)}" aria-label="Material">
        <input class="mat-qty" type="number" min="0.25" step="0.25" inputmode="decimal" value="${esc(m.quantity)}" aria-label="Quantity">
        <span class="unit">${unitLabel(known, m)}</span>
        <button type="button" class="ghost" aria-label="Remove material" data-remove="${i}">✕</button>
      </div>`;
    }).join("");
    $$(".mat-name", box).forEach((inp) => (inp.onchange = () => {
      readForm();
      // Only update the unit / New label so moving to the next field isn't disturbed
      const row = inp.closest(".mat-row");
      const m = state.form.materials[Number(row.dataset.i)];
      if (m) $(".unit", row).innerHTML = unitLabel(state.lists.materials.find((x) => x.id === m.material_id), m);
    }));
    $$("[data-remove]", box).forEach((b) => (b.onclick = () => { readForm(); f.materials.splice(Number(b.dataset.remove), 1); renderMaterialRows(); }));
  }

  // Copy what's on screen into state.form
  function readForm() {
    const f = state.form;
    if (!f || !$("#fDate")) return;
    if ($("#fUser")) f.user_id = $("#fUser").value;
    f.property = $("#fProperty").value;
    f.entry_date = $("#fDate").value;
    const h = parseFloat($("#fHours").value);
    f.hours = isNaN(h) ? 0 : h;
    if ($("#fService")) f.service_type_id = $("#fService").value;
    f.description = $("#fDesc").value;
    f.site_min_on = $("#fSiteMinOn").checked;
    f.site_minimum_amount = f.site_min_on ? $("#fSiteMinAmt").value.trim() : "";
    f.origination = $("#fOrig").checked;
    f.materials = $$(".mat-row").map((row) => {
      const name = $(".mat-name", row).value.trim();
      const known = state.lists.materials.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return {
        name: known ? known.name : name,
        quantity: parseFloat($(".mat-qty", row).value) || 0,
        unit: known ? known.unit || "each" : ($(".mat-unit", row) ? $(".mat-unit", row).value : ""),
        unit_price: known && known.price != null ? known.price : null,
        material_id: known ? known.id : null,
        is_new: !!name && !known,
      };
    });
  }

  async function saveEntry() {
    readForm();
    const f = state.form;
    const err = $("#formErr");
    err.textContent = "";
    const problems = [];
    if (!f.client_id) problems.push("Choose a client.");
    if (!f.entry_date) problems.push("Pick a date.");
    if (validateHours(true) === null) problems.push(f.hours === 0 ? "Enter the hours worked (more than 0)." : "Fix the hours.");
    if (activeServices().length && !f.service_type_id) problems.push("Choose a service.");
    if (!f.description.trim()) problems.push("Add a description.");
    if (f.materials.some((m) => m.name && !(m.quantity > 0))) problems.push("Each material needs a quantity.");
    if (f.materials.some((m) => m.name && m.is_new && !m.unit)) problems.push("Pick a unit (tbsp, cup, oz…) for each new material.");
    if (f.site_min_on && f.site_minimum_amount === "") problems.push("Enter the site minimum amount, or untick the site visit minimum box.");
    else if (f.site_minimum_amount !== "" && !(Number(f.site_minimum_amount) >= 0)) problems.push("Site minimum must be a dollar amount.");
    if (problems.length) { err.textContent = problems.join(" "); return; }

    // TT-06: warn for future dates or more than 7 days back
    const days = (parseISO(today()) - parseISO(f.entry_date)) / 86400000;
    const limit = cfg.OLD_DATE_WARNING_DAYS || 7;
    if (days < 0 && !(await confirmBox("Future date?", `This entry is dated ${niceDate(f.entry_date)}, which is in the future. Save it anyway?`, "Save anyway"))) return;
    if (days > limit && !(await confirmBox("Older date", `This entry is dated ${niceDate(f.entry_date)}, more than ${limit} days ago. Save it anyway?`, "Save anyway"))) return;

    const btn = $("#saveEntry");
    btn.disabled = true;
    try {
      let entry = {
        id: f.id || "", user_id: f.user_id, client_id: f.client_id, property: f.property, entry_date: f.entry_date,
        hours: f.hours, service_type_id: f.service_type_id || "", description: f.description.trim(),
        site_minimum_amount: f.site_minimum_amount, origination: f.origination,
      };
      let mats = f.materials.filter((m) => m.name).map((m) => ({ ...m, material_id: m.material_id || "", unit_price: m.unit_price == null ? "" : m.unit_price }));
      // Combine same day: add to the matching entry from the same day instead of a new one
      let combined = null;
      if (!f.id && combinesSameDay(f.user_id || state.me.id)) {
        combined = await findSameDayEntry(entry);
        if (combined) ({ entry, mats } = combineInto(combined, entry, mats));
      }
      await S.saveEntry(entry, mats);
      const wasEditing = !!f.id;
      let left = 0;
      if (!wasEditing && f.clock_id && f.user_id === state.me.id) {
        try { const c = await S.markClockLogged(f.clock_id, { addHours: f.hours }); left = clockLeft(c); } catch (e) { /* the entry is saved; the reminder may linger */ }
      }
      toast(wasEditing ? "Changes saved." : combined ? `Added to the ${combined.client_name} entry for ${niceDate(entry.entry_date)}: ${fmtH(entry.hours)} hours in all.${left >= 0.25 ? ` ${fmtH(left)} hours of your clocked time are still to log.` : ""}` : left >= 0.25 ? `Entry saved. ${fmtH(left)} hours of your clocked time are still to log.` : "Entry saved.");
      if (wasEditing) { state.form = null; go(state.returnView || "mytime"); }
      else {
        // Keep the date and person so the next entry for the same day is quick
        const keep = { entry_date: f.entry_date, user_id: f.user_id };
        // Clocked time split between clients: the rest stays filled in
        if (left >= 0.25) Object.assign(keep, { clock_id: f.clock_id, hours: left });
        state.form = Object.assign(blankForm(), keep);
        renderLog();
        renderClockNag();
      }
    } catch (e) {
      btn.disabled = false;
      err.textContent = S.friendlyError(e);
    }
  }

  // ---------- Combine same day (per person, under People) ----------
  function combinesSameDay(userId) {
    const p = (state.profiles || []).find((x) => x.id === userId) || (state.me && state.me.id === userId ? state.me : null);
    return !!(p && p.combine_same_day);
  }
  const minNum = (v) => (v === "" || v == null || Number(v) === 0 ? 0 : Number(v));
  const sameMin = (a, b) => minNum(a) === minNum(b);
  const sameText = (a, b) => (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();
  // An entry of theirs from that day, not in a QuickBooks file yet, identical in client, property, service, origination and site minimum
  async function findSameDayEntry(e) {
    const rows = await S.listEntries({ userId: e.user_id || state.me.id, from: e.entry_date, to: e.entry_date, notExported: true });
    const fits = rows.filter((x) => x.status === "pending" && !x.qb_exported_at && String(x.client_id) === String(e.client_id) &&
      sameText(x.property, e.property) && String(x.service_type_id || "") === String(e.service_type_id || "") && !!x.origination === !!e.origination &&
      sameMin(x.site_minimum_amount, e.site_minimum_amount));
    const best = fits.sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
    if (!best) return null;
    const desc = joinDescriptions(best.description, e.description);
    if (desc.length > 500 || best.hours + Number(e.hours) > 24) return null; // too long to join: saved as its own entry
    return best;
  }
  function joinDescriptions(a, b) {
    a = (a || "").trim(); b = (b || "").trim();
    if (!b || a.toLowerCase().includes(b.toLowerCase())) return a;
    if (!a || b.toLowerCase().includes(a.toLowerCase())) return b;
    return `${a.replace(/[.;,\s]+$/, "")}; ${b}`;
  }
  // The existing entry with the new hours, description, site minimum and materials added in
  function combineInto(old, e, mats) {
    const all = (old.materials || []).map((m) => ({ name: m.name, quantity: m.quantity, unit: m.unit || "", unit_price: m.unit_price == null ? "" : m.unit_price, material_id: m.material_id || "", is_new: !!m.is_new }));
    mats.forEach((m) => {
      const same = all.find((x) => (m.material_id ? String(x.material_id) === String(m.material_id) : !x.material_id && sameText(x.name, m.name)) && sameText(x.unit, m.unit));
      if (same) same.quantity = Math.round((Number(same.quantity) + Number(m.quantity)) * 100) / 100;
      else all.push({ ...m });
    });
    return {
      entry: { ...e, id: old.id, property: old.property || e.property, hours: Number(old.hours) + Number(e.hours),
        description: joinDescriptions(old.description, e.description), site_minimum_amount: old.site_minimum_amount == null ? "" : old.site_minimum_amount },
      mats: all,
    };
  }

  async function renderTodayList() {
    const box = $("#todayList");
    try {
      const d = state.form.entry_date || today();
      const rows = await S.listEntries({ userId: state.form.user_id, from: d, to: d });
      if (!$("#todayList")) return;
      const label = d === today() ? "Today" : niceDate(d);
      box.parentElement.querySelector("h2").textContent = `${label} · ${fmtH(sumH(rows))} hrs`;
      box.classList.remove("muted");
      box.innerHTML = rows.length ? rows.map((e) => entryHTML(e, true)).join("") : `<p class="muted">Nothing logged yet.</p>`;
      wireEntryButtons(box, rows, "log");
    } catch (e) { box.textContent = S.friendlyError(e); }
    renderPastList();
  }

  // Everything before the day shown above, newest first, in a section that opens and closes
  async function renderPastList() {
    const card = $("#pastCard");
    if (!card) return;
    card.ontoggle = () => { try { localStorage.setItem("hh_past_open", card.open ? "1" : "0"); } catch (e) { /* ignore */ } $("#pastHint").textContent = card.open ? "tap to close" : "tap to open"; };
    $("#pastHint").textContent = card.open ? "tap to close" : "tap to open";
    const box = $("#pastList");
    const shown = state.form.entry_date || today();
    const days = state.pastDays || 60;
    try {
      const rows = (await S.listEntries({ userId: state.form.user_id, from: addDays(today(), -days), to: today() })).filter((e) => e.entry_date !== shown);
      if (!$("#pastList")) return;
      box.classList.remove("muted");
      const byDay = new Map();
      rows.sort((a, b) => (a.entry_date < b.entry_date ? 1 : a.entry_date > b.entry_date ? -1 : 0)).forEach((e) => { if (!byDay.has(e.entry_date)) byDay.set(e.entry_date, []); byDay.get(e.entry_date).push(e); });
      box.innerHTML = (byDay.size ? Array.from(byDay).map(([d, list]) => `
        <div class="day" style="margin-bottom:14px"><div class="day-head"><h3>${esc(niceDate(d, { weekday: "long", month: "short", day: "numeric", year: d.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" }))}</h3><span class="hrs">${fmtH(sumH(list))} h</span></div>
        ${list.map((e) => entryHTML(e, true)).join("")}</div>`).join("") : `<p class="muted">Nothing logged in the last ${days} days.</p>`) +
        `<div class="btn-row" style="margin-top:12px"><button type="button" class="secondary small" id="pastMore">Show older entries</button></div>`;
      wireEntryButtons(box, rows, "log");
      $("#pastMore").onclick = () => { state.pastDays = days + 90; renderPastList(); };
    } catch (e) { box.textContent = S.friendlyError(e); }
  }

  // ---------- shared entry display ----------
  function entryHTML(e, showActions, showPerson) {
    const locked = !!e.qb_exported_at || e.status === "approved"; // locked once it's in a QuickBooks file
    return `<div class="entry">
      <div style="min-width:0">
        <div class="title">${esc(e.client_name)}${e.client_one_off ? ' <span class="badge oneoff">One-off</span>' : ""}${e.property && e.property !== e.client_name ? ` <span class="muted small">· ${esc(e.property)}</span>` : ""}
          ${locked ? `<span class="badge sent">In QuickBooks</span>` : ""}</div>
        <div class="desc">${esc(e.description)}</div>
        <div class="meta">${[showPerson ? esc(e.person_name) : "", e.service_name ? esc(e.service_name) : "", e.site_minimum_amount ? `Site minimum $${Number(e.site_minimum_amount).toFixed(2)}` : e.site_minimum ? "Site minimum" : "", e.origination ? "Origination" : "",
          e.materials.length ? "Materials: " + e.materials.map((m) => `${esc(m.name)} × ${m.quantity}${m.unit && m.unit !== "each" ? " " + esc(m.unit) : ""}${m.is_new ? " (new)" : ""}`).join(", ") : ""].filter(Boolean).join(" · ")}</div>
        ${showActions ? `<div class="btn-row" style="margin-top:6px">${locked && !isAdmin() ? `<span class="small muted">Already in a QuickBooks file. Ask an admin if it needs changing.</span>` :
          `<button type="button" class="secondary small" data-edit="${esc(e.id)}">Edit</button><button type="button" class="danger small" data-del="${esc(e.id)}">Delete</button>`}</div>` : ""}
      </div>
      <div class="hrs">${fmtH(e.hours)} h</div>
    </div>`;
  }
  function wireEntryButtons(root, rows, returnView) {
    $$("[data-edit]", root).forEach((b) => (b.onclick = () => editEntry(rows.find((e) => e.id === b.dataset.edit), returnView)));
    $$("[data-del]", root).forEach((b) => (b.onclick = async () => {
      const e = rows.find((x) => x.id === b.dataset.del);
      if (!(await confirmBox("Delete entry?", `${fmtH(e.hours)} hrs for ${e.client_name} on ${niceDate(e.entry_date)}. This can't be undone.`, "Delete"))) return;
      try { await S.deleteEntry(e.id); toast("Entry deleted."); go(state.view); } catch (err) { fail(err); }
    }));
  }
  function editEntry(e, returnView) {
    state.form = {
      id: e.id, user_id: e.user_id, client_id: e.client_id, property: e.property, entry_date: e.entry_date, hours: e.hours,
      service_type_id: e.service_type_id || "", description: e.description, site_minimum_amount: e.site_minimum_amount == null ? "" : e.site_minimum_amount, origination: e.origination,
      materials: e.materials.map((m) => ({ ...m })),
    };
    state.returnView = returnView;
    go("log");
  }

  // =====================================================================
  // My time: day and week totals (TT-10), my download (TT-11)
  // =====================================================================
  async function renderMyTime() {
    const el = $("#view-mytime");
    if (!state.weekStart) state.weekStart = mondayOf(today());
    const ws = state.weekStart;
    const we = addDays(ws, 6);
    el.innerHTML = `
      <div class="page-head">
        <div><p class="eyebrow">My time</p><h1>Week of ${esc(niceDate(ws, { month: "long", day: "numeric" }))}</h1></div>
        <div class="week-nav">
          <button type="button" class="secondary small" id="wkPrev" aria-label="Previous week">◀</button>
          <button type="button" class="secondary small" id="wkThis">This week</button>
          <button type="button" class="secondary small" id="wkNext" aria-label="Next week">▶</button>
        </div>
      </div>
      <div class="stat-row" id="weekStats"></div>
      <div class="card" id="weekDays"><p class="muted">Loading…</p></div>
      ${clockOn() ? `<div class="card" id="clockHist"><p class="muted">Loading…</p></div>` : ""}
      <div class="card">
        <h2>Download my time</h2>
        <div class="grid4">
          <div class="field"><label for="myFrom">From</label><input type="date" id="myFrom" value="${monthStart()}"></div>
          <div class="field"><label for="myTo">To</label><input type="date" id="myTo" value="${today()}"></div>
        </div>
        <button type="button" id="myDownload">Download Excel</button>
      </div>
      <div class="card">
        <h2>My time card for the year</h2>
        <p class="small muted" style="margin-top:0">One Excel file per year with a tab for each month. Fix anything here in the app, then download it again for an up-to-date copy.</p>
        <div class="btn-row"><select id="myYear" style="width:auto">${yearOptions()}</select><button type="button" id="myYearDl">Download time card</button></div>
      </div>`;
    $("#wkPrev").onclick = () => { state.weekStart = addDays(ws, -7); renderMyTime(); };
    $("#wkNext").onclick = () => { state.weekStart = addDays(ws, 7); renderMyTime(); };
    $("#wkThis").onclick = () => { state.weekStart = mondayOf(today()); renderMyTime(); };
    if (clockOn()) renderClockHistory(ws, we);
    $("#myYearDl").onclick = () => downloadYear(state.me, $("#myYear").value);
    $("#myDownload").onclick = async () => {
      const from = $("#myFrom").value, to = $("#myTo").value;
      try {
        const rows = await S.listEntries({ userId: state.me.id, from, to });
        await Exports.exportEntries(rows, { title: "My time", subtitle: `${state.me.full_name} · ${from} to ${to}`, filename: `${state.me.full_name || "My"} Time ${from} to ${to}.xlsx`, dailyTotals: true });
      } catch (e) { fail(e); }
    };
    try {
      const rows = await S.listEntries({ userId: state.me.id, from: ws, to: we });
      if (state.view !== "mytime") return;
      const total = sumH(rows);
      const pending = sumH(rows.filter((e) => !e.qb_exported_at));
      const todayRows = rows.filter((e) => e.entry_date === today());
      $("#weekStats").innerHTML = `
        <div class="stat"><div class="label">Today</div><div class="num">${fmtH(sumH(todayRows))}</div></div>
        <div class="stat"><div class="label">This week</div><div class="num">${fmtH(total)}</div></div>
        <div class="stat"><div class="label">Not yet in QuickBooks</div><div class="num">${fmtH(pending)}</div></div>`;
      let html = "";
      for (let i = 0; i < 7; i++) {
        const d = addDays(ws, i);
        const dayRows = rows.filter((e) => e.entry_date === d);
        const weekday = i < 5;
        const missing = weekday && !dayRows.length && d <= today();
        if (!dayRows.length && !weekday) continue;
        html += `<div class="day ${missing ? "empty" : ""}">
          <div class="day-head"><h3>${esc(niceDate(d))}</h3><span class="hrs">${fmtH(sumH(dayRows))} h</span></div>
          ${dayRows.length ? dayRows.map((e) => entryHTML(e, true)).join("") : `<div class="none">${missing ? "No time logged" : "—"}</div>`}
        </div>`;
      }
      $("#weekDays").innerHTML = html;
      wireEntryButtons($("#weekDays"), rows, "mytime");
    } catch (e) { $("#weekDays").textContent = S.friendlyError(e); }
  }

  // Yearly time card (one workbook per person per year). Clock punches only go in your own.
  function yearOptions() {
    const y = new Date().getFullYear();
    return [y, y - 1, y - 2].map((v) => `<option value="${v}">${v}</option>`).join("");
  }
  async function downloadYear(person, year) {
    try {
      const rows = await S.listEntries({ userId: person.id, from: `${year}-01-01`, to: `${year}-12-31` });
      const clock = person.id === state.me.id && clockOn()
        ? await S.listClock({ userId: person.id, from: new Date(Number(year), 0, 1).toISOString(), to: new Date(Number(year) + 1, 0, 1).toISOString() })
        : null;
      await Exports.exportYear(rows, { person: person.full_name || person.email, year, clock });
    } catch (e) { fail(e); }
  }
  function yearCardModal() {
    modal(`
      <h2>Yearly time card</h2>
      <p class="small muted">One Excel file for one person and one year, with a tab for each month.</p>
      <div class="grid2">
        <div class="field"><label for="ycPerson">Person</label><select id="ycPerson">${state.profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.full_name || p.email)}</option>`).join("")}</select></div>
        <div class="field"><label for="ycYear">Year</label><select id="ycYear">${yearOptions()}</select></div>
      </div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Download</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const p = state.profiles.find((x) => x.id === $("#ycPerson", m).value);
        await downloadYear(p, $("#ycYear", m).value);
        close();
      };
    });
  }

  // =====================================================================
  // Admin: review and export (TT-18 to TT-22)
  // =====================================================================
  function reviewDefaults() {
    return { from: monthStart(), to: today(), userId: "", clientId: "", status: "" };
  }
  // ---------- Not billed yet: billable time and receipts that haven't reached a client invoice ----------
  async function drawUnbilled(force) {
    const box = $("#rvUnbilled");
    if (!box) return;
    const fresh = state.unbilled && Date.now() - state.unbilled.at < 5 * 60000;
    if (!fresh || force) {
      try {
        const [entries, receipts] = await Promise.all([S.listEntries({ notExported: true }), S.listReceipts({}).catch(() => [])]);
        state.unbilled = {
          at: Date.now(),
          time: entries.filter((e) => e.service_billable),
          rc: receipts.filter((r) => r.cost_type === "billable" && !r.billed_at && r.status !== "duplicate"),
        };
      } catch (e) { box.innerHTML = `<h2 style="margin-top:0">Not billed yet</h2><p class="error-text">${esc(S.friendlyError(e))}</p>`; return; }
    }
    if (!$("#rvUnbilled")) return;
    const u = state.unbilled;
    const old = addDays(today(), -14);
    const oldTime = u.time.filter((e) => e.entry_date < old);
    const oldRc = u.rc.filter((r) => r.purchase_date < old);
    const rcSum = u.rc.reduce((n, r) => n + (Number(r.amount) || 0), 0);
    const oldest = u.time.reduce((m, e) => (!m || e.entry_date < m ? e.entry_date : m), "");
    const late = (n, what) => (n ? `<div class="small" style="color:var(--pink);font-weight:600;margin-top:4px">${n} ${what} more than 2 weeks old</div>` : `<div class="small muted" style="margin-top:4px">Nothing older than 2 weeks</div>`);
    box.innerHTML = `
      <h2 style="margin-top:0">Not billed yet</h2>
      <p class="small muted" style="margin-top:0">Billable work that hasn't reached a client invoice. Aim to keep both of these close to zero each week.</p>
      ${!u.time.length && !u.rc.length ? `<p><strong>All caught up.</strong> Every billable hour is in a QuickBooks file and every billable receipt is marked billed.</p>` : `
      <div class="stat-row" style="margin-bottom:0">
        <div class="stat">
          <div class="label">Billable time not in a QuickBooks file</div>
          <div class="num">${fmtH(sumH(u.time))} hours</div>
          <div class="small muted">${u.time.length} ${u.time.length === 1 ? "entry" : "entries"}</div>
          ${late(oldTime.length, oldTime.length === 1 ? "entry is" : "entries are")}
          ${u.time.length ? `<button type="button" class="secondary small" id="ubTime" style="margin-top:10px">Show this time</button>` : ""}
        </div>
        <div class="stat">
          <div class="label">Billable receipts not billed to a client</div>
          <div class="num">${money(rcSum)}</div>
          <div class="small muted">${u.rc.length} ${u.rc.length === 1 ? "receipt" : "receipts"}</div>
          ${late(oldRc.length, oldRc.length === 1 ? "receipt is" : "receipts are")}
          ${u.rc.length ? `<button type="button" class="secondary small" id="ubRc" style="margin-top:10px">Open in Receipts</button>` : ""}
        </div>
      </div>`}`;
    if ($("#ubTime")) $("#ubTime").onclick = () => { state.review = { ...reviewDefaults(), from: oldest, to: today(), status: "open" }; renderReview(); };
    if ($("#ubRc")) $("#ubRc").onclick = () => {
      if (!state.rc) state.rc = { tab: "queue", form: null, queue: {}, all: null };
      state.rc.tab = "queue";
      state.rc.queue = { status: "", type: "unbilled", userId: "", clientId: "", from: "", to: "", dupsOnly: false };
      go("receipts");
    };
  }
  // ---------- Clocked but not logged: everyone's clock stretches with hours still to log ----------
  async function drawUnlogged() {
    const box = $("#rvUnlogged");
    if (!box) return;
    try {
      await stopForgottenClocks(true);
      const rows = (await S.listClock({ from: dayStartIso(addDays(today(), -30)) })).filter((c) => clockLeft(c) >= 0.25 || needsCheck(c))
        .sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1));
      if (!$("#rvUnlogged")) return;
      if (!rows.length) { box.classList.add("hidden"); return; }
      const total = rows.reduce((n, c) => n + clockLeft(c), 0);
      box.classList.remove("hidden");
      box.innerHTML = `<h2 style="margin-top:0">Clocked but not logged</h2>
        <p class="small muted" style="margin-top:0">Clock stretches from the last 30 days with hours nobody has saved as a time entry yet: ${fmtH(total)} hours in all. Each person sees a reminder in the app until they log it or mark it not work time.</p>
        <div class="table-wrap"><table><thead><tr><th>Person</th><th>When</th><th>Clocked</th><th>Still to log</th></tr></thead><tbody>
        ${rows.map((c) => `<tr><td>${esc(personName(c.user_id))}</td><td>${esc(stretchText(c))}${needsCheck(c) ? ` <span class="nag-chip" style="cursor:default">Forgot to clock out · not checked yet</span>` : ""}</td><td>${esc(hm(clockMins(c)))}</td><td><strong>${fmtH(clockLeft(c))} h</strong></td></tr>`).join("")}
        </tbody></table></div>`;
    } catch (e) { box.classList.add("hidden"); }
  }
  // ---------- Forgotten clocks: how long a clock can run before it stops by itself ----------
  async function drawClockMax() {
    const box = $("#rvClockMax");
    if (!box) return;
    let h = null;
    try { h = await S.clockMaxHours(); } catch (e) { h = null; }
    if (!$("#rvClockMax") || !h) return; // hidden until supabase/16_auto_clock_out.sql is run
    box.classList.remove("hidden");
    box.innerHTML = `<h2 style="margin-top:0">Forgotten clocks</h2>
      <p class="small muted" style="margin-top:0">If someone forgets to clock out, their clock stops by itself after this many hours. They're asked when they really stopped and to log the hours.</p>
      <div class="btn-row" style="align-items:flex-end">
        <div class="field" style="margin:0"><label for="rvMaxH">Stop a clock after (hours)</label><input type="number" id="rvMaxH" min="1" max="24" step="0.5" value="${esc(String(h))}" style="max-width:120px"></div>
        <button type="button" class="secondary" id="rvMaxSave">Save</button>
      </div>`;
    $("#rvMaxSave").onclick = async () => {
      const v = parseFloat($("#rvMaxH").value);
      if (!(v >= 1 && v <= 24)) { toast("Pick a number of hours from 1 to 24.", true); return; }
      try { await S.saveClockMaxHours(v); state.clockMax = v; toast(`Saved. Clocks now stop by themselves after ${v} hours.`); } catch (e) { fail(e); }
    };
  }
  async function renderReview() {
    if (!isAdmin()) return;
    const el = $("#view-review");
    if (!state.review) state.review = reviewDefaults();
    const r = state.review;
    const client = clientById(r.clientId);
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin · download reports and the QuickBooks file</p><h1>Time reports</h1></div></div>
      <div class="card" id="rvUnbilled"><h2 style="margin-top:0">Not billed yet</h2><p class="muted">Checking…</p></div>
      <div class="card hidden" id="rvUnlogged"></div>
      <div class="card hidden" id="rvClockMax"></div>
      <div class="card">
        <div class="grid4">
          <div class="field"><label for="rvFrom">From</label><input type="date" id="rvFrom" value="${esc(r.from)}"></div>
          <div class="field"><label for="rvTo">To</label><input type="date" id="rvTo" value="${esc(r.to)}"></div>
          <div class="field"><label for="rvPerson">Person</label>
            <select id="rvPerson"><option value="">Everyone</option>${state.profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === r.userId ? "selected" : ""}>${esc(p.full_name || p.email)}</option>`).join("")}</select></div>
          <div class="field"><label for="rvStatus">QuickBooks</label>
            <select id="rvStatus"><option value="">All</option><option value="open" ${r.status === "open" ? "selected" : ""}>Not yet in a QuickBooks file</option><option value="sent" ${r.status === "sent" ? "selected" : ""}>In a QuickBooks file</option></select></div>
        </div>
        <div class="grid2">
          <div class="field"><label for="rvClient">Client</label>
            <input id="rvClient" list="rvClientList" placeholder="All clients" value="${esc(client ? client.name : "")}">
            <datalist id="rvClientList">${state.lists.clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div>

        </div>
      </div>
      <div class="stat-row" id="rvStats"></div>
      <div class="card">
        <div class="btn-row" style="margin-bottom:12px">
          <button type="button" class="secondary" id="rvUnlock">Unlock selected</button>
          <span style="flex:1"></span>
          <button type="button" class="secondary" id="rvExport">Download this list</button>
          <button type="button" class="secondary" id="rvByPerson">Time by person</button>
          <button type="button" class="secondary" id="rvYear">Yearly time card</button>
          <button type="button" class="secondary" id="rvClientSum">Client summary</button>
          <button type="button" id="rvQB">QuickBooks file</button>
        </div>
        <div class="table-wrap" id="rvTable"><p class="muted">Loading…</p></div>
      </div>`;

    const reload = () => { renderReview(); };
    drawUnbilled();
    drawUnlogged();
    drawClockMax();
    $("#rvFrom").onchange = (e) => { r.from = e.target.value; reload(); };
    $("#rvTo").onchange = (e) => { r.to = e.target.value; reload(); };
    $("#rvPerson").onchange = (e) => { r.userId = e.target.value; reload(); };
    $("#rvStatus").onchange = (e) => { r.status = e.target.value; reload(); };
    $("#rvClient").onchange = (e) => {
      const v = e.target.value.trim().toLowerCase();
      const c = state.lists.clients.find((x) => x.name.toLowerCase() === v);
      if (v && !c) { toast("No client found with that name.", true); return; }
      r.clientId = c ? c.id : "";
      reload();
    };

    let rows = [];
    try {
      rows = await S.listEntries({ from: r.from, to: r.to, userId: r.userId, clientId: r.clientId, notExported: r.status === "open", exported: r.status === "sent" });
    } catch (e) { $("#rvTable").textContent = S.friendlyError(e); return; }
    if (state.view !== "review") return;

    $("#rvStats").innerHTML = `
      <div class="stat"><div class="label">Entries</div><div class="num">${rows.length}</div></div>
      <div class="stat"><div class="label">Hours</div><div class="num">${fmtH(sumH(rows))}</div></div>
      <div class="stat"><div class="label">Not yet in QuickBooks</div><div class="num">${fmtH(sumH(rows.filter((e) => !e.qb_exported_at)))}</div></div>
      <div class="stat"><div class="label">In QuickBooks</div><div class="num">${fmtH(sumH(rows.filter((e) => e.qb_exported_at)))}</div></div>`;

    $("#rvTable").innerHTML = rows.length ? `
      <table>
        <thead><tr><th><input type="checkbox" id="rvAll" aria-label="Select all"></th><th>Date</th><th>Person</th><th>Client</th><th>Service</th><th class="num">Hours</th><th>Description</th><th>Materials</th><th>QuickBooks</th><th></th></tr></thead>
        <tbody>${rows.map((e) => `<tr>
          <td><input type="checkbox" class="rvSel" value="${esc(e.id)}" aria-label="Select entry"></td>
          <td style="white-space:nowrap">${esc(niceDate(e.entry_date, { month: "short", day: "numeric" }))}</td>
          <td>${esc(e.person_name)}</td>
          <td>${esc(e.client_name)}${e.client_one_off ? ' <span class="badge oneoff">One-off</span>' : ""}${e.property && e.property !== e.client_name ? `<div class="small muted">${esc(e.property)}</div>` : ""}</td>
          <td>${esc(e.service_name)}</td>
          <td class="num">${fmtH(e.hours)}</td>
          <td>${esc(e.description)}</td>
          <td>${e.materials.map((m) => `${esc(m.name)} × ${m.quantity}${m.unit && m.unit !== "each" ? " " + esc(m.unit) : ""}${m.is_new ? ' <span class="badge new">New</span>' : ""}`).join("<br>")}</td>
          <td>${e.qb_exported_at ? '<span class="badge sent">In QuickBooks</span>' : ""}</td>
          <td style="white-space:nowrap"><button type="button" class="ghost small" data-edit="${esc(e.id)}">Edit</button><button type="button" class="ghost small" data-hist="${esc(e.id)}">History</button></td>
        </tr>`).join("")}</tbody>
      </table>` : `<p class="muted">No time matches these filters.</p>`;

    const selected = () => $$(".rvSel:checked").map((c) => c.value);
    const all = $("#rvAll");
    if (all) all.onchange = () => $$(".rvSel").forEach((c) => (c.checked = all.checked));
    $$("[data-edit]", $("#rvTable")).forEach((b) => (b.onclick = () => editEntry(rows.find((e) => e.id === b.dataset.edit), "review")));
    $$("[data-hist]", $("#rvTable")).forEach((b) => (b.onclick = () => showHistory(rows.find((e) => e.id === b.dataset.hist))));

    $("#rvUnlock").onclick = async () => {
      const ids = selected();
      if (!ids.length) return toast("Tick the entries to unlock first.");
      if (!(await confirmBox("Unlock entries?", "The person will be able to change these entries again, and they'll go into the next QuickBooks file again. Only do this if you'll fix them in QuickBooks too.", "Unlock"))) return;
      try { await S.unlock(ids); state.unbilled = null; toast(`${ids.length} unlocked.`); reload(); } catch (e) { fail(e); }
    };
    $("#rvExport").onclick = () => Exports.exportEntries(rows, {
      title: "Time review", withPerson: true,
      subtitle: `${client ? client.name + " · " : ""}${r.from} to ${r.to}`,
      filename: `Harmony Horticulture Time ${r.from} to ${r.to}.xlsx`,
    }).catch(fail);
    $("#rvByPerson").onclick = () => byPersonModal();
    $("#rvYear").onclick = () => yearCardModal();
    $("#rvClientSum").onclick = async () => {
      try {
        if (client) {
          const list = await S.listEntries({ clientId: client.id, from: r.from, to: r.to });
          await Exports.exportClientSummary(list, client.name, { from: r.from, to: r.to });
        } else { // no client picked: every client with time in the range, one tab each
          const list = await S.listEntries({ from: r.from, to: r.to, userId: r.userId });
          if (!list.length) return toast("No time in this date range.");
          await Exports.exportAllClientSummaries(list, { from: r.from, to: r.to });
        }
      } catch (e) { fail(e); }
    };
    $("#rvQB").onclick = () => quickBooksModal();
  }

  function byPersonModal() {
    const r = state.review;
    modal(`
      <h2>Time by person</h2>
      <p class="small muted">A summary tab with everyone's totals, then one tab per person.</p>
      <div class="grid2">
        <div class="field"><label for="bpFrom">From</label><input type="date" id="bpFrom" value="${esc(r.from)}"></div>
        <div class="field"><label for="bpTo">To</label><input type="date" id="bpTo" value="${esc(r.to)}"></div>
      </div>
      <label>People</label>
      <div style="max-height:220px;overflow-y:auto;margin-bottom:14px">
        ${state.profiles.filter((p) => p.active).map((p) => `<div><label class="check"><input type="checkbox" class="bpP" value="${esc(p.id)}" checked> ${esc(p.full_name || p.email)}</label></div>`).join("")}
      </div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Download</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const ids = $$(".bpP:checked", m).map((c) => c.value);
        if (!ids.length) return toast("Pick at least one person.");
        const from = $("#bpFrom", m).value, to = $("#bpTo", m).value;
        try {
          const rows = await S.listEntries({ from, to, userIds: ids });
          await Exports.exportTimeByPerson(rows, state.profiles.filter((p) => ids.includes(p.id)), { from, to });
          close();
        } catch (e) { fail(e); }
      };
    });
  }

  function quickBooksModal() {
    const r = state.review;
    modal(`
      <h2>QuickBooks file</h2>
      <p class="small muted">All billable time and materials, in the same columns as your QuickBooks bill sheet (Product/Service, Description, Qty, Customer), with who logged each line and whether materials are reimbursable. The Materials tab shows who used what and any receipt they sent in. Entries already in a QuickBooks file are left out so nothing is billed twice.</p>
      <div class="grid2">
        <div class="field"><label for="qbFrom">From</label><input type="date" id="qbFrom" value="${esc(r.from)}"></div>
        <div class="field"><label for="qbTo">To</label><input type="date" id="qbTo" value="${esc(r.to)}"></div>
      </div>
      <div class="field"><label class="check"><input type="checkbox" id="qbAgain"> Include time already in a QuickBooks file (re-download)</label></div>
      <div id="qbInfo" class="small"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-close>Cancel</button><button data-go>Download</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const from = $("#qbFrom", m).value, to = $("#qbTo", m).value;
        const again = $("#qbAgain", m).checked;
        try {
          const rows = await S.listEntries({ from, to, notExported: !again });
          // Receipts a few days either side, to tell which materials are owed back to the person
          const receipts = await S.listReceipts({ from: from ? addDays(from, -3) : "", to: to ? addDays(to, 3) : "" }).catch(() => []);
          const { sent, held } = await Exports.exportQuickBooks(rows, { from, to, receipts });
          const fresh = sent.filter((e) => !e.qb_exported_at);
          if (fresh.length) { await S.markExported(fresh.map((e) => e.id)); state.unbilled = null; }
          close();
          toast(`${sent.length} entries in the file${held.length ? `, ${held.length} held back (see the "Held back" tab)` : ""}.`);
          if (state.view === "review") renderReview();
        } catch (e) { fail(e); }
      };
    });
  }

  async function showHistory(e) {
    let rows = [];
    try { rows = await S.entryHistory(e.id); } catch (err) { return fail(err); }
    const fields = { client_id: "Client", property: "Property", entry_date: "Date", hours: "Hours", service_type_id: "Service", description: "Description", site_minimum_amount: "Site minimum $", origination: "Origination", status: "Status", qb_exported_at: "QuickBooks file" };
    const show = (k, v) => {
      if (k === "client_id") { const c = clientById(v); return c ? c.name : v; }
      if (k === "service_type_id") { const s = state.lists.serviceTypes.find((x) => x.id === Number(v)); return s ? s.name : "—"; }
      return v == null || v === "" ? "—" : v;
    };
    const html = rows.map((h) => {
      const when = new Date(h.changed_at).toLocaleString();
      let detail = "";
      if (h.action === "update" && h.old_data && h.new_data) {
        detail = Object.keys(fields).filter((k) => String(h.old_data[k]) !== String(h.new_data[k]))
          .map((k) => `<div class="small">${fields[k]}: <s>${esc(show(k, h.old_data[k]))}</s> → ${esc(show(k, h.new_data[k]))}</div>`).join("") || `<div class="small muted">Materials or no visible change</div>`;
      }
      return `<div class="entry"><div><div class="title">${esc({ insert: "Created", update: "Changed", delete: "Deleted" }[h.action] || h.action)} by ${esc(personName(h.changed_by))}</div><div class="meta">${esc(when)}</div>${detail}</div></div>`;
    }).join("");
    modal(`<h2>Entry history</h2><p class="small muted">${esc(e.client_name)} · ${esc(niceDate(e.entry_date))} · ${fmtH(e.hours)} hrs</p>${html || "<p class='muted'>No history yet.</p>"}<div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`,
      (m, close) => { $("[data-close]", m).onclick = close; });
  }

  // =====================================================================
  // Admin: people and invitations (TT-02)
  // =====================================================================
  // =====================================================================
  // Consultant check: their bill vs. the time they logged vs. what's paid
  // =====================================================================
  function lastMonth() {
    const d = new Date();
    const first = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const last = new Date(d.getFullYear(), d.getMonth(), 0);
    return { from: isoDate(first), to: isoDate(last) };
  }
  const money = (n) => "$" + (Math.round((n || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // People who send Harmony a bill: everyone active who isn't an admin
  const billingPeople = () => state.profiles.filter((p) => p.active !== false && p.role !== "admin");
  const sameVendor = (p, vendor) => {
    const v = String(vendor || "").toLowerCase();
    return [p.full_name, p.qb_name].filter(Boolean).some((n) => v.includes(n.toLowerCase()) || n.toLowerCase().includes(v));
  };

  async function renderCheck() {
    if (!isAdmin()) return;
    const el = $("#view-check");
    if (!state.check) {
      const people = billingPeople();
      state.check = { ...lastMonth(), userId: people.length ? people[0].id : "", bill: null, fileName: "", paid: "", openBills: undefined };
    }
    const c = state.check;
    const person = state.profiles.find((p) => p.id === c.userId);
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin · before you pay a consultant's bill</p><h1>Consultant check</h1></div></div>
      <div class="card">
        <p class="muted small" style="margin-top:0">Pick the person and the month, then add the bill or time log they sent you. The app lines it up against the time they logged here, visit by visit, and shows anything that doesn't match. Nothing is saved or changed.</p>
        <div class="grid4">
          <div class="field"><label for="ccPerson">Consultant</label>
            <select id="ccPerson">${billingPeople().map((p) => `<option value="${esc(p.id)}" ${p.id === c.userId ? "selected" : ""}>${esc(p.full_name || p.email)}</option>`).join("")}</select></div>
          <div class="field"><label for="ccFrom">From</label><input type="date" id="ccFrom" value="${esc(c.from)}"></div>
          <div class="field"><label for="ccTo">To</label><input type="date" id="ccTo" value="${esc(c.to)}"></div>
          <div class="field"><label for="ccPaid">Paid so far ($)</label><input type="number" id="ccPaid" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(c.paid)}"></div>
        </div>
        <div class="field"><label for="ccFile">Their bill or time log (.xlsx or .csv)</label>
          <input type="file" id="ccFile" accept=".xlsx,.csv">
          <p class="muted small" style="margin:6px 0 0">${c.fileName ? `Using <strong>${esc(c.fileName)}</strong> (${c.bill.lines.length} lines). Choose another file to replace it.` : "Their own time log works best (Property, Service Date, Hours, Description, Rate). The QuickBooks bill sheet works too, but it has no dates, so it's compared client by client."}</p></div>
        <div id="ccOpen"></div>
      </div>
      <div class="stat-row" id="ccStats"></div>
      <div id="ccBody"></div>`;

    $("#ccPerson").onchange = (e) => { c.userId = e.target.value; c.bill = null; c.fileName = ""; c.paid = ""; renderCheck(); };
    $("#ccFrom").onchange = (e) => { c.from = e.target.value; renderCheck(); };
    $("#ccTo").onchange = (e) => { c.to = e.target.value; renderCheck(); };
    $("#ccPaid").onchange = (e) => { c.paid = e.target.value; renderCheck(); };
    $("#ccFile").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const rows = await window.ConsultantCheck.readBillFile(f);
        const bill = window.ConsultantCheck.parseBill(rows);
        if (bill.error) return toast(bill.error, true);
        if (!bill.lines.length) return toast("No time lines found in that file.", true);
        c.bill = bill; c.fileName = f.name;
        // Use the bill's own dates when they fall outside the month picked
        const dates = bill.lines.map((l) => l.date).filter(Boolean).sort();
        if (dates.length && (dates[0] < c.from || dates[dates.length - 1] > c.to)) { c.from = dates[0].slice(0, 8) + "01"; c.to = isoDate(new Date(Number(dates[0].slice(0, 4)), Number(dates[0].slice(5, 7)), 0)); if (dates[dates.length - 1] > c.to) c.to = dates[dates.length - 1]; }
        renderCheck();
      } catch (err) { console.warn(err); toast("Couldn't read that file. Save it as .xlsx or .csv and try again.", true); }
    };

    // Bills from this person QuickBooks still shows as open (from the dashboard's A/P report)
    if (c.openBills === undefined) { c.openBills = null; S.latestOpenBills().then((ob) => { c.openBills = ob || false; if (state.view === "check") renderCheck(); }); }
    const open = person && c.openBills ? c.openBills.items.filter((b) => sameVendor(person, b.name) && Number(b.open) > 0) : [];
    if (person && c.openBills) {
      $("#ccOpen").innerHTML = open.length
        ? `<p class="small" style="margin:4px 0 0"><strong>QuickBooks shows ${open.length === 1 ? "this bill" : "these bills"} from ${esc(person.full_name)} still unpaid</strong> (as of ${esc(niceDate(c.openBills.asOf, { month: "short", day: "numeric" }))}): ${open.map((b) => `${esc(b.num || b.type)} dated ${esc(niceDate(b.date, { month: "short", day: "numeric" }))}, ${money(b.amount)} with ${money(b.open)} open`).join("; ")}.</p>`
        : `<p class="small muted" style="margin:4px 0 0">QuickBooks shows no unpaid bills from ${esc(person.full_name)} (as of ${esc(niceDate(c.openBills.asOf, { month: "short", day: "numeric" }))}).</p>`;
    }

    let entries = [];
    try { entries = c.userId ? await S.listEntries({ userId: c.userId, from: c.from, to: c.to }) : []; }
    catch (e) { $("#ccBody").innerHTML = `<div class="card">${esc(S.friendlyError(e))}</div>`; return; }
    if (state.view !== "check") return;

    const lines = c.bill ? c.bill.lines.filter((l) => !l.date || (l.date >= c.from && l.date <= c.to)) : [];
    const res = window.ConsultantCheck.compare(entries, lines, { hasDates: c.bill ? c.bill.hasDates : true });
    c.result = res;
    const t = res.totals;
    const paid = Number(c.paid) || 0;
    const billTotal = t.billAmount;
    $("#ccStats").innerHTML = `
      <div class="stat"><div class="label">Logged in the app</div><div class="num">${fmtH(t.appHours)} hrs</div></div>
      <div class="stat"><div class="label">On their bill</div><div class="num">${c.bill ? fmtH(t.billHours) + " hrs" : "–"}</div></div>
      <div class="stat" style="border-left-color:${c.bill && Math.abs(t.diff) >= 0.01 ? "var(--pink)" : "var(--leaf)"}"><div class="label">Difference</div><div class="num">${c.bill ? (t.diff > 0 ? "+" : "") + fmtH(t.diff) + " hrs" : "–"}</div></div>
      <div class="stat"><div class="label">Bill total</div><div class="num">${c.bill && c.bill.hasAmounts ? money(billTotal) : "–"}</div></div>
      <div class="stat"><div class="label">Paid</div><div class="num">${money(paid)}</div></div>
      <div class="stat" style="border-left-color:${c.bill && c.bill.hasAmounts && billTotal - paid > 0.005 ? "var(--pink)" : "var(--leaf)"}"><div class="label">Still owed</div><div class="num">${c.bill && c.bill.hasAmounts ? money(billTotal - paid) : "–"}</div></div>`;

    if (!c.bill) {
      $("#ccBody").innerHTML = `<div class="card"><p class="muted" style="margin:0">${entries.length ? `${esc(person ? person.full_name : "They")} logged ${fmtH(t.appHours)} hours across ${entries.length} entries in these dates. Add their bill above to compare.` : "No time logged in these dates. Add their bill above to see what's on it."}</p></div>`;
      return;
    }
    const issues = res.visits.filter((v) => !v.ok);
    const vrow = (v) => `<tr>
      <td>${esc(v.client)}</td>
      ${res.useDates ? `<td style="white-space:nowrap">${v.date ? esc(niceDate(v.date, { month: "short", day: "numeric" })) : ""}${v.appDate ? `<div class="muted small">app: ${esc(niceDate(v.appDate, { month: "short", day: "numeric" }))}</div>` : ""}</td>` : ""}
      <td class="num">${fmtH(v.appHours)}</td><td class="num">${fmtH(v.billHours)}</td>
      <td>${v.ok ? `<span class="badge approved">${esc(v.status)}</span>` : `<span class="badge pending">${esc(v.status)}</span>`}</td>
      <td class="small">${esc(v.billDesc.join("; ") || v.appDesc.join("; "))}</td></tr>`;
    const head = `<thead><tr><th>Client</th>${res.useDates ? "<th>Date</th>" : ""}<th class="num">App hrs</th><th class="num">Bill hrs</th><th>Result</th><th>Description</th></tr></thead>`;
    $("#ccBody").innerHTML = `
      <div class="card">
        <div class="btn-row" style="margin-bottom:12px"><h2 style="margin:0;flex:1">${issues.length ? `${issues.length} ${issues.length === 1 ? "thing" : "things"} to check` : "Everything matches"}</h2>
          <button type="button" id="ccDownload">Download Excel</button></div>
        ${!res.useDates ? `<p class="muted small">This file has no dates, so hours are compared client by client for the whole period.</p>` : ""}
        ${issues.length ? `<div class="table-wrap"><table>${head}<tbody>${issues.map(vrow).join("")}</tbody></table></div>` : `<p class="muted">Every visit on the bill matches the time logged in the app.</p>`}
      </div>
      <div class="card">
        <h2 style="margin-top:0">By client</h2>
        <div class="table-wrap"><table><thead><tr><th>Client</th><th class="num">App hrs</th><th class="num">Bill hrs</th><th class="num">Difference</th>${c.bill.hasAmounts ? '<th class="num">Billed</th>' : ""}</tr></thead>
          <tbody>${res.clients.map((x) => `<tr><td>${esc(x.client)}${x.issues ? ' <span class="badge pending">check</span>' : ""}</td><td class="num">${fmtH(x.appHours)}</td><td class="num">${fmtH(x.billHours)}</td><td class="num">${Math.abs(x.diff) >= 0.01 ? (x.diff > 0 ? "+" : "") + fmtH(x.diff) : ""}</td>${c.bill.hasAmounts ? `<td class="num">${money(x.billAmount)}</td>` : ""}</tr>`).join("")}</tbody></table></div>
      </div>
      <details class="card"><summary style="cursor:pointer;font-weight:600">Every visit (${res.visits.length})</summary>
        <div class="table-wrap" style="margin-top:12px"><table>${head}<tbody>${res.visits.map(vrow).join("")}</tbody></table></div></details>`;
    $("#ccDownload").onclick = async () => {
      try {
        await window.Exports.exportConsultantCheck(res, { person: person ? person.full_name : "", from: c.from, to: c.to, fileName: c.fileName, paid, hasAmounts: c.bill.hasAmounts });
      } catch (e) { fail(e); }
    };
  }

  async function renderPeople() {
    if (!isAdmin()) return;
    const el = $("#view-people");
    let invites = [];
    let access = null; // last sign-in etc. from the admin-users function
    let accessError = "";
    try { state.profiles = await S.listProfiles(); invites = await S.listInvitations(); } catch (e) { fail(e); }
    try { access = await S.listAccess(); } catch (e) { accessError = S.friendlyError(e); }
    const accessOf = (id) => (access || []).find((a) => a.id === id) || null;
    const signInCell = (p) => {
      const a = accessOf(p.id);
      if (!a) return `<span class="muted">-</span>`;
      const when = a.last_sign_in_at ? new Date(a.last_sign_in_at).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never";
      const note = !p.active ? "" : a.needs_password ? (a.temp_password_set_at ? "Has a temporary password" : "Hasn't chosen a password yet") : "";
      return `${esc(when)}${note ? `<br><span class="small muted">${esc(note)}</span>` : ""}`;
    };
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>People</h1></div></div>
      <div class="card">
        <h2>Invite someone</h2>
        <p class="small muted">They get an email with a link to set their password. Only invited people can get in.<br><b>Consultant</b> and <b>Technician</b> log and see only their own time. <b>Admin</b> also sees everyone's time, downloads reports and manages people and lists.</p>
        <div class="grid4">
          <div class="field"><label for="ivName">Name <span class="req">*</span></label><input id="ivName"></div>
          <div class="field"><label for="ivEmail">Email <span class="req">*</span></label><input id="ivEmail" type="email"></div>
          <div class="field"><label for="ivRole">Role <span class="req">*</span></label>
            <select id="ivRole"><option value="">Choose…</option>${roleOptions("")}</select></div>
          <div class="field" style="padding-top:28px"><button type="button" id="ivSend" style="width:100%">Send invitation</button></div>
        </div>
        ${invites.length ? `<p class="small"><b>Waiting to accept:</b> ${invites.map((i) => `${esc(i.full_name || i.email)} (${esc(i.email)}, ${esc(i.role)})`).join("; ")}</p>` : ""}
      </div>
      <div class="card">
        <h2>Who has access</h2>
        <p class="small muted">Everyone who can sign in to the Time Tracker and the Report Builder (they share one login).</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last sign-in</th><th></th></tr></thead>
          <tbody>${state.profiles.map((p) => `<tr data-id="${esc(p.id)}">
            <td>${esc(p.full_name || "")}${p.active ? "" : ` <span class="small muted">(turned off)</span>`}</td>
            <td>${esc(p.email)}</td>
            <td>${esc(roleLabel(p.role))}</td>
            <td class="small">${signInCell(p)}</td>
            <td style="text-align:right">${p.id === state.me.id ? `<span class="small muted">You</span>` : `<button type="button" class="small secondary" data-reset style="white-space:nowrap">Reset password</button>`}</td>
          </tr>`).join("")}</tbody>
        </table></div>
        ${accessError ? `<p class="small error-text">Couldn't load sign-in details: ${esc(accessError)}</p>` : ""}
        <p class="hint"><b>Reset password</b> gives the person a temporary password to pass on to them. It shows once, and they're asked to choose their own the next time they sign in. Passwords are stored scrambled, so nobody (admins included) can look up someone's current password.</p>
      </div>
      <div class="card">
        <h2>Team</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>QuickBooks name</th><th>Active</th><th title="Combine same-day entries">Combine same day</th><th></th></tr></thead>
          <tbody>${state.profiles.map((p) => `<tr data-id="${esc(p.id)}">
            <td><input class="pName" value="${esc(p.full_name)}" aria-label="Name"></td>
            <td>${esc(p.email)}</td>
            <td><select class="pRole" aria-label="Role" ${p.id === state.me.id ? "disabled" : ""}>${roleOptions(p.role)}</select></td>
            <td><input class="pQB" value="${esc(p.qb_name || "")}" placeholder="e.g. Robbie Stephens" aria-label="QuickBooks name"></td>
            <td><input type="checkbox" class="pActive" ${p.active ? "checked" : ""} ${p.id === state.me.id ? "disabled" : ""} aria-label="Active"></td>
            <td><input type="checkbox" class="pCombine" ${p.combine_same_day ? "checked" : ""} aria-label="Combine same-day entries"></td>
            <td><button type="button" class="small" data-save>Save</button></td>
          </tr>`).join("")}</tbody>
        </table></div>
        <p class="hint">QuickBooks name is the name used in your QuickBooks Product/Service, for example "Consulting Time:Horticultural Consulting; Site Inspection <b>Robbie Stephens</b>". Turn off Active when someone leaves; their past time stays. <b>Combine same day</b> (on for everyone unless you untick it) adds a person's new entry to their entry from the same day with the same client, property, service, origination and site minimum (hours added up, descriptions joined) instead of saving a separate one, until it goes into a QuickBooks file.</p>
      </div>`;
    $("#ivSend").onclick = async () => {
      const full_name = $("#ivName").value.trim(), email = $("#ivEmail").value.trim(), role = $("#ivRole").value;
      if (!full_name || !email || !role) return toast("Name, email and role are all needed.", true);
      try { await S.invite({ email, full_name, role }); toast(`Invitation sent to ${email}.`); renderPeople(); } catch (e) { fail(e); }
    };
    $$("[data-save]", el).forEach((b) => (b.onclick = async () => {
      const tr = b.closest("tr");
      const id = tr.dataset.id;
      const patch = { full_name: $(".pName", tr).value.trim(), qb_name: $(".pQB", tr).value.trim() || null, combine_same_day: $(".pCombine", tr).checked };
      if (id !== state.me.id) { patch.role = $(".pRole", tr).value; patch.active = $(".pActive", tr).checked; }
      try {
        await S.updateProfile(id, patch);
        const p = state.profiles.find((x) => x.id === id); if (p) Object.assign(p, patch);
        if (id === state.me.id) Object.assign(state.me, patch);
        toast("Saved.");
      } catch (e) { fail(e); }
    }));
    $$("[data-reset]", el).forEach((b) => (b.onclick = async () => {
      const p = state.profiles.find((x) => x.id === b.closest("tr").dataset.id);
      const name = p.full_name || p.email;
      const ok = await confirmBox(
        `Reset ${name}'s password?`,
        `Their current password stops working and they're signed out everywhere. You'll get a temporary password to give them, and they'll choose their own the next time they sign in.`,
        "Reset password"
      );
      if (!ok) return;
      b.disabled = true;
      try {
        const r = await S.resetPassword(p.id);
        await renderPeople();
        showTempPassword(r);
      } catch (e) { fail(e); b.disabled = false; }
    }));
  }

  // Shows a new temporary password once. It isn't saved anywhere, so it can't be shown again.
  function showTempPassword(r) {
    const name = r.full_name || r.email;
    modal(`
      <h2>Temporary password for ${esc(name)}</h2>
      <p class="small muted">Give this to ${esc(name)} in person, by phone or by text. This is the only time it's shown. If it gets lost, just reset it again.</p>
      <div class="field"><label>Email</label><div><b>${esc(r.email)}</b></div></div>
      <div class="field"><label for="tmpPw">Temporary password</label>
        <input id="tmpPw" readonly value="${esc(r.temp_password)}" style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:1.2rem;letter-spacing:1px"></div>
      <p class="small">When they sign in with it, the app asks them to choose their own password before they can do anything else.${r.signed_out === false ? " (They may stay signed in on a device they're already using until it refreshes.)" : ""}</p>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-copy>Copy</button><button data-done>Done</button></div>
    `, (m, close) => {
      const input = $("#tmpPw", m);
      input.onfocus = () => input.select();
      $("[data-copy]", m).onclick = async () => {
        try { await navigator.clipboard.writeText(r.temp_password); toast("Copied."); }
        catch (e) { input.focus(); input.select(); toast("Press Ctrl+C (or Cmd+C) to copy."); }
      };
      $("[data-done]", m).onclick = close;
    });
  }

  // =====================================================================
  // Admin: clients, materials, service types (TT-15, TT-16)
  // =====================================================================
  async function renderLists() {
    if (!isAdmin()) return;
    const el = $("#view-lists");
    const tab = state.listsTab;
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Lists</h1></div></div>
      <div class="tabs">
        ${[["clients", "Clients"], ["vendors", "Vendors"], ["materials", "Materials"], ["newmats", "New materials to review"], ["services", "Service types"]].map(([id, label]) => `<button type="button" data-tab="${id}" class="${tab === id ? "active" : ""}">${label}</button>`).join("")}
      </div>
      <div class="card" id="listBody"></div>`;
    $$("[data-tab]", el).forEach((b) => (b.onclick = () => { state.listsTab = b.dataset.tab; renderLists(); }));
    const body = $("#listBody");
    if (tab === "clients") renderClientsTab(body);
    if (tab === "vendors") renderVendorsTab(body);
    if (tab === "materials") renderMaterialsTab(body);
    if (tab === "newmats") renderNewMaterialsTab(body);
    if (tab === "services") renderServicesTab(body);
  }
  async function refreshLists() { state.lists = await S.loadLists(); }

  // Shared "update from a file" window for clients, materials and services
  function importModal({ title, intro, accept, turnOffLabel, extraLabel, parse, save }) {
    modal(`
      <h2>${esc(title)}</h2>
      <div class="small muted" style="margin-bottom:12px">${intro}</div>
      <div class="field"><label for="imFile">File</label><input id="imFile" type="file" accept="${accept}"></div>
      <div class="field"><label class="check"><input type="checkbox" id="imOff"> ${esc(turnOffLabel)}</label></div>
      ${extraLabel ? `<div class="field"><label class="check"><input type="checkbox" id="imExtra"> ${esc(extraLabel)}</label></div>` : ""}
      <div id="imInfo" class="small"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-close>Cancel</button><button data-go disabled>Update list</button></div>`,
    (m, close) => {
      let rows = null;
      $("[data-close]", m).onclick = close;
      $("#imFile", m).onchange = async (ev) => {
        const file = ev.target.files[0];
        rows = null; $("[data-go]", m).disabled = true;
        if (!file) return;
        try {
          rows = parse(await Importers.readFileRows(file));
          $("#imInfo", m).textContent = `Found ${rows.length} rows. Click Update list to load them.`;
          $("[data-go]", m).disabled = !rows.length;
        } catch (e) { $("#imInfo", m).innerHTML = `<span class="error-text">${esc(e.message)}</span>`; }
      };
      $("[data-go]", m).onclick = async () => {
        try {
          const go = $("[data-go]", m); go.disabled = true; go.textContent = "Updating…";
          const r = await save(rows, $("#imOff", m).checked, extraLabel ? $("#imExtra", m).checked : false);
          await refreshLists(); close();
          toast(`${r.added} added, ${r.updated} matched${r.changed != null ? ` (${r.changed} with new details)` : ""}${r.turned_off ? `, ${r.turned_off} turned off` : ""}.`);
          renderLists();
        } catch (e) { $("[data-go]", m).disabled = false; $("[data-go]", m).textContent = "Update list"; fail(e); }
      };
    });
  }
  // "a@b.com" / "(480) 555-0101" as tap-to-email and tap-to-call links
  const mailLink = (e) => (e ? `<a href="mailto:${esc(e)}">${esc(e)}</a>` : "");
  const telLink = (p) => (p ? p.split(/,\s*/).map((x) => { const d = x.replace(/[^\d+]/g, ""); return d.length >= 7 ? `<a href="tel:${esc(d)}">${esc(x)}</a>` : esc(x); }).join("<br>") : "");

  function renderClientsTab(body) {
    body.innerHTML = `
      <div class="btn-row" style="margin-bottom:12px">
        <input id="clSearch" type="search" placeholder="Search clients" style="max-width:320px">
        <select id="clType" style="max-width:180px"><option value="">All customers</option><option value="recurring">Recurring</option><option value="oneoff">One-off</option></select>
        <button type="button" id="clAdd">+ Add client</button>
        <button type="button" class="secondary" id="clBulk">Add several</button>
        <button type="button" class="secondary" id="clImport">Update from QuickBooks</button>
      </div>
      <div class="table-wrap" id="clTable"></div>
      <p class="hint">Customers are matched on their QuickBooks full name, so two customers with the same short name stay separate. Update from QuickBooks also brings in each customer's email, phone, contact name and addresses. Turn a client off instead of deleting it: it disappears from search but old entries keep the name.</p>`;
    const draw = () => {
      const q = $("#clSearch").value.trim().toLowerCase();
      const type = $("#clType").value;
      const list = state.lists.clients.filter((c) => (!q || [c.name, c.qb_name, c.contact_name, c.contact_email, c.phone, c.bill_address, c.ship_address].some((x) => (x || "").toLowerCase().includes(q)))
        && (!type || (type === "oneoff") === !!c.one_off));
      $("#clTable").innerHTML = `<table><thead><tr><th>Client</th><th>Contact</th><th>Address</th><th>Type</th><th>Properties</th><th>Active</th><th></th></tr></thead><tbody>
        ${list.slice(0, 150).map((c) => `<tr><td>${esc(c.name)}${c.qb_name && c.qb_name !== c.name ? `<div class="small muted">QuickBooks: ${esc(c.qb_name)}</div>` : ""}</td>
          <td class="small">${[c.contact_name && c.contact_name !== c.name ? esc(c.contact_name) : "", mailLink(c.contact_email), telLink(c.phone)].filter(Boolean).join("<br>") || '<span class="muted">—</span>'}</td>
          <td class="small">${esc(c.ship_address || c.bill_address || "") || '<span class="muted">—</span>'}</td>
          <td>${c.one_off ? '<span class="badge oneoff">One-off</span>' : "Recurring"}</td><td>${esc((c.properties || []).join(", "))}</td><td>${c.active ? "Yes" : "No"}</td><td><button type="button" class="ghost small" data-cl="${c.id}">Edit</button></td></tr>`).join("")}
        </tbody></table>${list.length > 150 ? `<p class="hint">Showing 150 of ${list.length}. Search to narrow it down.</p>` : ""}`;
      $$("[data-cl]").forEach((b) => (b.onclick = () => clientModal(clientById(b.dataset.cl))));
    };
    $("#clSearch").oninput = draw;
    $("#clType").onchange = draw;
    $("#clAdd").onclick = () => clientModal(null);
    $("#clBulk").onclick = bulkClientsModal;
    $("#clImport").onclick = () => importModal({
      title: "Update customers from QuickBooks",
      intro: "In QuickBooks, go to <b>Reports</b>, open <b>Customer Contact List</b>, and use <b>Export &gt; Export to Excel</b>. Choose that file here. Customers are matched on their <b>Customer full name</b>, and each one's email, phone, contact name, bill address and ship address come in with it. A client first added under the contact's name (like &quot;Joel Broder&quot;) is renamed to its QuickBooks name (like &quot;59 Evergreen&quot;) and keeps its time. New ones are added, and existing ones keep their properties and one-off setting. Blank cells in the file never erase anything.",
      accept: ".xlsx,.csv",
      turnOffLabel: "Turn off customers that aren't in this file",
      extraLabel: "Replace emails, phones and contact names with QuickBooks's (otherwise QuickBooks only fills in blanks)",
      parse: Importers.parseQuickBooksCustomers,
      save: (rows, off, replace) => S.importClients(rows, off, replace),
    });
    draw();
  }
  // Paste a list of clients, one per line. Names already on the list are skipped.
  function bulkClientsModal() {
    modal(`
      <h2>Add several clients</h2>
      <p class="small muted">Type or paste one client per line, using the customer's full name as it appears in QuickBooks. You can paste a column straight from a spreadsheet. Names already on the list are skipped.</p>
      <div class="field"><label for="bkNames">Clients</label><textarea id="bkNames" rows="10" placeholder="Smith Residence&#10;Desert Ridge HOA&#10;Mitschelles:Hargreaves"></textarea></div>
      <div class="field"><label class="check"><input type="checkbox" id="bkOneOff"> These are one-off customers (not recurring)</label></div>
      <p class="small" id="bkInfo"></p>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Add clients</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      const key = (x) => x.replace(/\s+/g, " ").trim().toLowerCase();
      const parse = () => {
        const known = new Set();
        state.lists.clients.forEach((c) => { known.add(key(c.name)); if (c.qb_name) known.add(key(c.qb_name)); });
        const seen = new Set(); const fresh = []; let dupes = 0;
        $("#bkNames", m).value.split(/\r?\n/).map((l) => l.split("\t")[0].replace(/\s+/g, " ").trim()).filter(Boolean).forEach((n) => {
          const k = key(n);
          if (known.has(k) || seen.has(k)) { dupes++; return; }
          seen.add(k); fresh.push(n);
        });
        return { fresh, dupes };
      };
      $("#bkNames", m).oninput = () => {
        const { fresh, dupes } = parse();
        $("#bkInfo", m).textContent = fresh.length || dupes ? `${fresh.length} new${dupes ? `, ${dupes} already on the list` : ""}.` : "";
      };
      $("[data-go]", m).onclick = async () => {
        const { fresh, dupes } = parse();
        if (!fresh.length) return toast(dupes ? "All of those are already on the list." : "Add at least one name.", true);
        const btn = $("[data-go]", m); btn.disabled = true;
        const one_off = $("#bkOneOff", m).checked;
        let added = 0;
        try {
          for (const name of fresh) {
            await S.saveClient({ name, qb_name: name, properties: [], one_off, active: true });
            added++;
          }
          await refreshLists(); close(); toast(`${added} client${added === 1 ? "" : "s"} added${dupes ? `, ${dupes} already on the list` : ""}.`); renderLists();
        } catch (e) {
          btn.disabled = false;
          try { await refreshLists(); } catch (e2) { /* ignore */ }
          fail(e);
        }
      };
    });
  }
  function clientModal(c) {
    c = c || { name: "", qb_name: "", properties: [], one_off: false, active: true };
    modal(`
      <h2>${c.id ? "Edit client" : "Add client"}</h2>
      <div class="field"><label for="cmName">Client name <span class="req">*</span></label><input id="cmName" value="${esc(c.name)}"></div>
      <div class="field"><label for="cmQB">QuickBooks full name</label><input id="cmQB" value="${esc(c.qb_name || "")}" placeholder="Exactly as in QuickBooks"><div class="hint">Used to match customers and on the QuickBooks file.</div></div>
      <div class="field"><label for="cmProps">Properties</label><textarea id="cmProps" placeholder="One per line">${esc((c.properties || []).join("\n"))}</textarea></div>
      <div class="field"><label for="cmContact">Contact name</label><input id="cmContact" value="${esc(c.contact_name || "")}"></div>
      <div class="field"><label for="cmEmail">Email</label><input id="cmEmail" type="email" value="${esc(c.contact_email || "")}"><div class="hint">Filled in on reports sent to this client.</div></div>
      <div class="field"><label for="cmPhone">Phone</label><input id="cmPhone" type="tel" value="${esc(c.phone || "")}"></div>
      <div class="field"><label for="cmBill">Bill address</label><input id="cmBill" value="${esc(c.bill_address || "")}"></div>
      <div class="field"><label for="cmShip">Ship address (property)</label><input id="cmShip" value="${esc(c.ship_address || "")}"></div>
      <div class="field"><label class="check"><input type="checkbox" id="cmOneOff" ${c.one_off ? "checked" : ""}> One-off customer (not recurring)</label></div>
      <div class="field"><label class="check"><input type="checkbox" id="cmActive" ${c.active ? "checked" : ""}> Active</label></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Save</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const name = $("#cmName", m).value.trim();
        if (!name) return toast("Client name is needed.", true);
        try {
          await S.saveClient({ id: c.id, name, qb_name: $("#cmQB", m).value.trim(), properties: $("#cmProps", m).value.split("\n").map((s) => s.trim()).filter(Boolean), one_off: $("#cmOneOff", m).checked, active: $("#cmActive", m).checked,
            contact_name: $("#cmContact", m).value, contact_email: $("#cmEmail", m).value, phone: $("#cmPhone", m).value, bill_address: $("#cmBill", m).value, ship_address: $("#cmShip", m).value });
          await refreshLists(); close(); toast("Client saved."); renderLists();
        } catch (e) { fail(e); }
      };
    });
  }

  function renderVendorsTab(body) {
    const vendors = state.lists.vendors || [];
    body.innerHTML = `
      <div class="btn-row" style="margin-bottom:12px">
        <input id="vdSearch" type="search" placeholder="Search vendors" style="max-width:320px">
        <select id="vdShow" style="max-width:200px"><option value="">Active vendors</option><option value="contact">With contact details</option><option value="1099">Tracked for 1099</option><option value="off">Turned off</option></select>
        <button type="button" id="vdAdd">+ Add vendor</button>
        <button type="button" class="secondary" id="vdImport">Update from QuickBooks</button>
      </div>
      <div class="table-wrap" id="vdTable"></div>
      <p class="hint">Vendors are matched on their QuickBooks vendor name. Update from QuickBooks adds new vendors and fills in contact details; notes you add here stay. Everyone signed in can look up a vendor; only admins can change the list.</p>`;
    const draw = () => {
      const q = $("#vdSearch").value.trim().toLowerCase();
      const show = $("#vdShow").value;
      const list = vendors.filter((v) => (show === "off" ? !v.active : v.active)
        && (show !== "contact" || v.email || v.phone)
        && (show !== "1099" || v.track_1099)
        && (!q || [v.name, v.company, v.contact_name, v.email, v.phone, v.address, v.notes].some((x) => (x || "").toLowerCase().includes(q))));
      $("#vdTable").innerHTML = !vendors.length
        ? `<p class="muted">No vendors yet. Click <b>Update from QuickBooks</b> and choose the Vendor Contact List export.</p>`
        : `<table><thead><tr><th>Vendor</th><th>Contact</th><th>Address</th><th>1099</th><th></th></tr></thead><tbody>
        ${list.slice(0, 200).map((v) => `<tr><td>${esc(v.name)}${v.company ? `<div class="small muted">${esc(v.company)}</div>` : ""}${v.notes ? `<div class="small">${esc(v.notes)}</div>` : ""}</td>
          <td class="small">${[esc(v.contact_name || ""), mailLink(v.email), telLink(v.phone)].filter(Boolean).join("<br>") || '<span class="muted">—</span>'}</td>
          <td class="small">${esc(v.address || "") || '<span class="muted">—</span>'}</td><td>${v.track_1099 ? "Yes" : ""}</td>
          <td><button type="button" class="ghost small" data-vd="${v.id}">Edit</button></td></tr>`).join("") || `<tr><td colspan="5" class="muted">No vendors match.</td></tr>`}
        </tbody></table>${list.length > 200 ? `<p class="hint">Showing 200 of ${list.length}. Search to narrow it down.</p>` : ""}`;
      $$("[data-vd]").forEach((b) => (b.onclick = () => vendorModal(vendors.find((v) => String(v.id) === b.dataset.vd))));
    };
    $("#vdSearch").oninput = draw;
    $("#vdShow").onchange = draw;
    $("#vdAdd").onclick = () => vendorModal(null);
    $("#vdImport").onclick = () => importModal({
      title: "Update vendors from QuickBooks",
      intro: "In QuickBooks, go to <b>Reports</b>, open <b>Vendor Contact List</b>, and use <b>Export &gt; Export to Excel</b>. Choose that file here. Vendors are matched on their <b>Vendor</b> name. New ones are added; for existing ones, QuickBooks fills in company, contact, email, phone, address and account number. Blank cells never erase anything, and tax IDs are not brought in.",
      accept: ".xlsx,.csv",
      turnOffLabel: "Turn off vendors that aren't in this file",
      parse: Importers.parseQuickBooksVendors,
      save: (rows, off) => S.importVendors(rows, off),
    });
    draw();
  }
  function vendorModal(v) {
    v = v || { name: "", active: true };
    modal(`
      <h2>${v.id ? "Edit vendor" : "Add vendor"}</h2>
      <div class="field"><label for="vmName">Vendor name <span class="req">*</span></label><input id="vmName" value="${esc(v.name)}"><div class="hint">Exactly as in QuickBooks, so updates match.</div></div>
      <div class="field"><label for="vmCo">Company</label><input id="vmCo" value="${esc(v.company || "")}"></div>
      <div class="field"><label for="vmContact">Contact name</label><input id="vmContact" value="${esc(v.contact_name || "")}"></div>
      <div class="field"><label for="vmEmail">Email</label><input id="vmEmail" type="email" value="${esc(v.email || "")}"></div>
      <div class="field"><label for="vmPhone">Phone</label><input id="vmPhone" type="tel" value="${esc(v.phone || "")}"></div>
      <div class="field"><label for="vmAddr">Address</label><input id="vmAddr" value="${esc(v.address || "")}"></div>
      <div class="field"><label for="vmAcct">Our account number with them</label><input id="vmAcct" value="${esc(v.account_no || "")}"></div>
      <div class="field"><label for="vmNotes">Notes</label><textarea id="vmNotes" rows="3" placeholder="What they supply, who to ask for, terms">${esc(v.notes || "")}</textarea></div>
      <div class="field"><label class="check"><input type="checkbox" id="vm1099" ${v.track_1099 ? "checked" : ""}> Tracked for 1099</label></div>
      <div class="field"><label class="check"><input type="checkbox" id="vmActive" ${v.active !== false ? "checked" : ""}> Active</label></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Save</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const name = $("#vmName", m).value.trim();
        if (!name) return toast("Vendor name is needed.", true);
        try {
          await S.saveVendor({ id: v.id, name, company: $("#vmCo", m).value, contact_name: $("#vmContact", m).value, email: $("#vmEmail", m).value,
            phone: $("#vmPhone", m).value, address: $("#vmAddr", m).value, account_no: $("#vmAcct", m).value, notes: $("#vmNotes", m).value,
            track_1099: $("#vm1099", m).checked, active: $("#vmActive", m).checked });
          await refreshLists(); close(); toast("Vendor saved."); renderLists();
        } catch (e) { fail(e); }
      };
    });
  }

  const money2 = (v) => (v == null || v === "" ? "—" : "$" + Number(v).toFixed(2));
  function renderMaterialsTab(body) {
    body.innerHTML = `
      <div class="btn-row" style="margin-bottom:12px">
        <button type="button" id="mtAdd">+ Add material</button>
        <button type="button" class="secondary" id="mtImport">Update from Materials Price List</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Material</th><th>Store</th><th>Unit</th><th class="num">Client price per unit</th><th class="num">Our cost</th><th>Package size</th><th>Active</th><th></th></tr></thead><tbody>
      ${state.lists.materials.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.store || "")}</td><td>${esc(m.unit)}</td><td class="num">${money2(m.price)}</td><td class="num">${money2(m.cost)}</td><td class="small">${esc(m.unit_size || "")}</td><td>${m.active ? "Yes" : "Retired"}</td><td><button type="button" class="ghost small" data-mt="${m.id}">Edit</button></td></tr>`).join("")}
      </tbody></table></div>
      <p class="hint">People pick a material, then enter how many of its unit they used (for example 3 tbsp). Retired materials stop showing in the list but stay on old entries.</p>`;
    $("#mtAdd").onclick = () => materialModal(null);
    $("#mtImport").onclick = () => importModal({
      title: "Update from Materials Price List",
      intro: "Open the <b>Materials Price List</b> Google Sheet, go to <b>File &gt; Download &gt; Microsoft Excel (.xlsx)</b>, and choose that file here. The client charge column sets each material's unit and price (for example \"$.20 / tbsp\").",
      accept: ".xlsx,.csv",
      turnOffLabel: "Retire materials that aren't in this file",
      parse: Importers.parseMaterialsSheet,
      save: (rows, off) => S.importMaterials(rows, off),
    });
    $$("[data-mt]").forEach((b) => (b.onclick = () => materialModal(state.lists.materials.find((x) => x.id === Number(b.dataset.mt)))));
  }
  function materialModal(mat, after) {
    mat = mat || { name: "", unit: "each", price: "", active: true };
    modal(`
      <h2>${mat.id ? "Edit material" : "Add material"}</h2>
      <div class="field"><label for="mmName">Name <span class="req">*</span></label><input id="mmName" value="${esc(mat.name)}"></div>
      <div class="grid2">
        <div class="field"><label for="mmUnit">Unit people enter</label><input id="mmUnit" value="${esc(mat.unit || "each")}" placeholder="tbsp, cup, oz, ft, each"></div>
        <div class="field"><label for="mmPrice">Client price per unit ($)</label><input id="mmPrice" type="number" step="0.01" min="0" value="${mat.price == null ? "" : esc(mat.price)}"></div>
        <div class="field"><label for="mmStore">Store</label><input id="mmStore" value="${esc(mat.store || "")}"></div>
        <div class="field"><label for="mmCost">Our cost ($)</label><input id="mmCost" type="number" step="0.01" min="0" value="${mat.cost == null ? "" : esc(mat.cost)}"></div>
      </div>
      <div class="field"><label for="mmSize">Package size</label><input id="mmSize" value="${esc(mat.unit_size || "")}" placeholder="e.g. 5 lbs = 80 oz"></div>
      <div class="field"><label class="check"><input type="checkbox" id="mmActive" ${mat.active ? "checked" : ""}> Active (uncheck to retire)</label></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Save</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const name = $("#mmName", m).value.trim();
        if (!name) return toast("Name is needed.", true);
        try {
          const id = await S.saveMaterial({
            id: mat.id, name, unit: $("#mmUnit", m).value.trim(), price: $("#mmPrice", m).value, store: $("#mmStore", m).value.trim(),
            cost: $("#mmCost", m).value, unit_size: $("#mmSize", m).value.trim(), client_charge: mat.client_charge, active: $("#mmActive", m).checked,
          });
          if (after) await after(id);
          await refreshLists(); close(); toast("Material saved."); renderLists();
        } catch (e) { fail(e); }
      };
    });
  }

  async function renderNewMaterialsTab(body) {
    body.innerHTML = `<p class="muted">Loading…</p>`;
    let rows = [];
    try { rows = await S.listNewMaterials(); } catch (e) { body.textContent = S.friendlyError(e); return; }
    body.innerHTML = rows.length ? `
      <p class="small muted">Materials people typed that aren't on the list yet. Add them to the list, or dismiss if it was a one-off.</p>
      <div class="table-wrap"><table><thead><tr><th>Material typed</th><th class="num">Qty</th><th>Unit</th><th>Date</th><th>Person</th><th>Client</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${r.quantity}</td><td>${esc(r.unit || "")}</td><td>${esc(r.entry_date || "")}</td><td>${esc(r.person_name)}</td><td>${esc(r.client_name)}</td>
        <td style="white-space:nowrap"><button type="button" class="small" data-addlist="${r.id}">Add to list</button> <button type="button" class="secondary small" data-dismiss="${r.id}">Dismiss</button></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Nothing to review.</p>`;
    $$("[data-addlist]", body).forEach((b) => (b.onclick = () => {
      const r = rows.find((x) => String(x.id) === b.dataset.addlist);
      const existing = state.lists.materials.find((x) => x.name.toLowerCase() === r.name.toLowerCase());
      if (existing) { S.resolveNewMaterial(r.id, existing.id).then(() => { toast("Linked to the existing material."); renderLists(); }).catch(fail); return; }
      materialModal({ name: r.name, unit: r.unit || "each", price: "", active: true }, (id) => S.resolveNewMaterial(r.id, id));
    }));
    $$("[data-dismiss]", body).forEach((b) => (b.onclick = async () => {
      try { await S.resolveNewMaterial(Number(b.dataset.dismiss), null); toast("Dismissed."); renderLists(); } catch (e) { fail(e); }
    }));
  }

  function renderServicesTab(body) {
    body.innerHTML = `
      <p class="small muted">These come from your QuickBooks Products and Services list. A service with someone's name is only offered to that person; the rest are offered to everyone. Turn off any you don't log time against.</p>
      <div class="btn-row" style="margin-bottom:12px">
        <button type="button" id="svAdd">+ Add service</button>
        <button type="button" class="secondary" id="svImport">Update from QuickBooks</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Service</th><th>Offered to</th><th class="num">Rate</th><th>Billable</th><th>Active</th><th></th></tr></thead><tbody>
      ${state.lists.serviceTypes.map((s) => `<tr><td>${esc(s.name)}<div class="small muted">${esc(s.help_text || "")}</div></td><td>${esc(s.for_person || "Everyone")}</td><td class="num">${money2(s.rate)}</td><td>${s.billable ? "Yes" : "No"}</td><td>${s.active ? "Yes" : "No"}</td><td><button type="button" class="ghost small" data-sv="${s.id}">Edit</button></td></tr>`).join("")}
      </tbody></table></div>`;
    $("#svAdd").onclick = () => serviceModal(null);
    $("#svImport").onclick = () => importModal({
      title: "Update services from QuickBooks",
      intro: "In QuickBooks, go to <b>Sales &gt; Products and services</b>, click the export icon, and choose the file it downloads. Services that name a person are matched to that person by name.",
      accept: ".csv,.xlsx",
      turnOffLabel: "Turn off services that aren't in this file",
      parse: (rows) => Importers.parseQuickBooksServices(rows, state.profiles.map((p) => ({ name: p.full_name || p.qb_name })).filter((p) => p.name)),
      save: (rows, off) => S.importServices(rows, off),
    });
    $$("[data-sv]").forEach((b) => (b.onclick = () => serviceModal(state.lists.serviceTypes.find((x) => x.id === Number(b.dataset.sv)))));
  }
  function serviceModal(s) {
    s = s || { name: "", help_text: "", qb_item: "", for_person: "", billable: true, sort_order: state.lists.serviceTypes.length + 1, active: true };
    const names = Array.from(new Set(state.profiles.map((p) => p.full_name).filter(Boolean).concat(s.for_person ? [s.for_person] : [])));
    modal(`
      <h2>${s.id ? "Edit service" : "Add service"}</h2>
      <div class="field"><label for="smName">Name <span class="req">*</span></label><input id="smName" value="${esc(s.name)}"></div>
      <div class="field"><label for="smFor">Offered to</label>
        <select id="smFor"><option value="">Everyone</option>${names.map((n) => `<option value="${esc(n)}" ${n === s.for_person ? "selected" : ""}>${esc(n)} only</option>`).join("")}</select></div>
      <div class="field"><label for="smHelp">What it covers</label><input id="smHelp" value="${esc(s.help_text || "")}"></div>
      <div class="field"><label for="smQB">QuickBooks Product/Service <span class="req">*</span></label><input id="smQB" value="${esc(s.qb_item || "")}" placeholder="Category:Name, as in QuickBooks"></div>
      <div class="grid2">
        <div class="field"><label for="smRate">Rate ($)</label><input id="smRate" type="number" step="0.01" min="0" value="${s.rate == null ? "" : esc(s.rate)}"></div>
        <div class="field"><label for="smOrder">Order in list</label><input id="smOrder" type="number" value="${esc(s.sort_order)}"></div>
      </div>
      <div class="field"><label class="check"><input type="checkbox" id="smBill" ${s.billable ? "checked" : ""}> Billable</label><label class="check"><input type="checkbox" id="smActive" ${s.active ? "checked" : ""}> Active</label></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Save</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        const name = $("#smName", m).value.trim(), qb = $("#smQB", m).value.trim() || name;
        if (!name) return toast("Name is needed.", true);
        try {
          await S.saveServiceType({ id: s.id, name, category: s.category, for_person: $("#smFor", m).value, rate: $("#smRate", m).value, help_text: $("#smHelp", m).value.trim(), qb_item: qb, billable: $("#smBill", m).checked, sort_order: $("#smOrder", m).value, active: $("#smActive", m).checked });
          await refreshLists(); close(); toast("Saved."); renderLists();
        } catch (e) { fail(e); }
      };
    });
  }

  // =====================================================================
  // Receipts and bills: send one in (everyone), review queue, reports and
  // email settings (admins). Nothing here goes to QuickBooks: admins key it
  // in themselves and mark it "Entered in QuickBooks".
  // =====================================================================
  // For a client purchase: does it go on their invoice, or is it part of a fixed-price job?
  const RC_TYPES = [
    ["billable", "Billable", "Goes on the client's invoice"],
    ["estimated", "Estimated job", "Fixed-price job, like an inclusive bed or rose bid"],
  ];
  const RC_ALL_TYPES = RC_TYPES.concat([["overhead", "Field/Office Supplies", ""]]);
  const rcTypeLabel = (t) => (RC_ALL_TYPES.find((x) => x[0] === t) || [t, t])[1];
  const RC_PAID = { card: "Company card", personal: "Paid myself, needs reimbursement", account: "Invoice to pay" };
  const paidText = (r) => (r.paid_with === "card" ? `${r.card_name || "Company card"}${r.card_last4 ? " " + r.card_last4 : ""}` : RC_PAID[r.paid_with] || r.paid_with);
  const kindLabel = (r) => (r.kind === "bill" ? "Invoice" : "Receipt");
  // "Split · receipt total $120.00" for one part of a receipt split between clients
  const splitNote = (r) => (r.split_group ? `Split · receipt total ${signedMoney(r.split_total != null ? r.split_total : r.amount)}` : "");
  const blankPart = () => ({ id: null, client_id: null, clientTyped: "", amount: "", cost_type: "billable", notes: "" });
  const cents = (v) => Math.round(Number(v || 0) * 100);
  const RC_STATUS = { to_review: ["To review", "pending"], entered: ["Complete: in QuickBooks", "approved"], duplicate: ["Set aside: duplicate", "sent"] };
  const rcStatusBadge = (r) => { const [l, c] = RC_STATUS[r.status] || [r.status, "sent"]; return `<span class="badge ${c}">${esc(l)}</span>`; };
  const signedMoney = (n) => (n < 0 ? "−" : "") + money(Math.abs(n));
  const shortDate = (s) => (s ? niceDate(s, { month: "short", day: "numeric" }) : "");
  const LAST_CARD_KEY = "hh_last_card";
  // The card someone used last, so their own card is picked for them next time
  const lastCard = () => { try { const v = JSON.parse(localStorage.getItem(LAST_CARD_KEY)); return v && typeof v === "object" ? { name: v.name || null, last4: v.last4 || null } : { name: null, last4: null }; } catch (e) { return { name: null, last4: null }; } };

  function blankReceipt() {
    return {
      id: null, kind: "receipt", vendor: "", amount: "", isReturn: false, purchase_date: today(), due_date: "", paid_with: "", card_name: null, card_last4: null, reimbursable: false, forWhat: "",
      ref_number: "", cost_type: "", client_id: null, property: "", notes: "", file: null, previewUrl: null, photo_path: null, photo_name: null, photo_type: null, photo_hash: null,
      invoice_note: "", split_group: null, parts: [], removedParts: [],
    };
  }

  // ---------- split between clients ----------
  function splitEditorHTML(f) {
    if (!f.parts.length) f.parts = [{ ...blankPart(), notes: f.notes || "" }, blankPart()];
    const total = cents(f.amount);
    const used = f.parts.reduce((n, p) => n + cents(p.amount), 0);
    const left = total - used;
    const clients = state.lists.clients.filter((c) => c.active && !isAdminClient(c));
    return `
      <div class="field"><label>How is it split? <span class="req">*</span></label>
        <p class="small muted" style="margin-top:0">Add each client, how much of the receipt is theirs, and the reason for their part. The amounts have to add up to the total.</p>
        <datalist id="rcSplitClients">${clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>
        ${f.parts.map((p, i) => {
          const c = clientById(p.client_id);
          return `<div class="rc-split" data-part="${i}">
            <div class="rc-split-head"><strong>Client ${i + 1}</strong>${f.parts.length > 2 ? `<button type="button" class="ghost small" data-rmpart="${i}">Remove</button>` : ""}</div>
            <input class="sp-client" list="rcSplitClients" placeholder="Start typing the client's name" autocomplete="off" value="${esc(c ? c.name : p.clientTyped || "")}" aria-label="Client ${i + 1}">
            <div class="rc-split-row">
              <div class="rc-split-amt"><span>$</span><input class="sp-amount" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0.00" value="${esc(p.amount)}" aria-label="Amount for client ${i + 1}"></div>
              <select class="sp-type" aria-label="Billing for client ${i + 1}">${RC_TYPES.map(([v, l]) => `<option value="${v}" ${p.cost_type === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
            </div>
            <textarea class="sp-notes" maxlength="500" rows="2" placeholder="Reason for this client, like mulch for the front beds" aria-label="Reason for the purchase for client ${i + 1}">${esc(p.notes || "")}</textarea>
          </div>`;
        }).join("")}
        <button type="button" class="secondary small" id="rcAddPart">+ Add another client</button>
        <p id="rcSplitLeft" class="small" style="margin:10px 0 0;font-weight:600;color:${total && left === 0 ? "var(--green)" : "var(--pink)"}">${splitLeftText(total, left)}</p>
      </div>`;
  }
  function splitLeftText(total, left) {
    if (!total) return "Fill in the total above first.";
    if (left === 0) return "✓ The split adds up to the total.";
    return left > 0 ? `$${(left / 100).toFixed(2)} still to split.` : `$${(-left / 100).toFixed(2)} more than the total.`;
  }
  function readSplitParts(f) {
    $$(".rc-split").forEach((row) => {
      const p = f.parts[Number(row.dataset.part)];
      if (!p) return;
      const typed = $(".sp-client", row).value.trim();
      const c = state.lists.clients.find((x) => x.active && x.name.toLowerCase() === typed.toLowerCase());
      p.client_id = c ? c.id : null;
      p.clientTyped = typed;
      p.amount = $(".sp-amount", row).value;
      p.cost_type = $(".sp-type", row).value;
      p.notes = $(".sp-notes", row).value;
    });
  }
  function wireSplitEditor(body, redraw) {
    if (!$("#rcAddPart")) return;
    const f = state.rc.form;
    const update = () => {
      readSplitParts(f);
      const total = cents($("#rcAmount").value);
      const left = total - f.parts.reduce((n, p) => n + cents(p.amount), 0);
      const el = $("#rcSplitLeft");
      el.textContent = splitLeftText(total, left);
      el.style.color = total && left === 0 ? "var(--green)" : "var(--pink)";
    };
    $$(".sp-amount, .sp-client", body).forEach((i) => i.addEventListener("input", update));
    $("#rcAmount").addEventListener("input", update);
    $("#rcAddPart").onclick = () => { readReceiptForm(); f.parts.push(blankPart()); redraw(true); };
    $$("[data-rmpart]", body).forEach((b) => (b.onclick = () => {
      readReceiptForm();
      const [gone] = f.parts.splice(Number(b.dataset.rmpart), 1);
      if (gone && gone.id) f.removedParts.push(gone);
      redraw(true);
    }));
  }

  async function renderReceipts() {
    const el = $("#view-receipts");
    if (!state.rc) state.rc = { tab: "send", form: null, queue: { status: "to_review", type: "", userId: "", clientId: "", from: "", to: "", dupsOnly: false }, all: null };
    const rc = state.rc;
    const tabs = [["send", rc.form && rc.form.id ? "Edit receipt" : "Send one in"], ["mine", "My receipts"]];
    if (isAdmin()) tabs.push(["queue", "Review queue"], ["reports", "Reports"], ["settings", "Settings"]);
    if (!tabs.some((t) => t[0] === rc.tab)) rc.tab = "send";
    el.innerHTML = `
      <div class="page-head"><div><p class="eyebrow">${isAdmin() ? "Receipts and invoices · nothing goes to QuickBooks from here" : "Every receipt in within 24 hours"}</p><h1>Receipts</h1></div></div>
      <div class="tabs">${tabs.map(([id, label]) => `<button type="button" data-rctab="${id}" class="${rc.tab === id ? "active" : ""}">${esc(label)}</button>`).join("")}</div>
      <div id="rcBody"></div>`;
    $$("[data-rctab]", el).forEach((b) => (b.onclick = () => { rc.tab = b.dataset.rctab; renderReceipts(); }));
    const body = $("#rcBody");
    if (rc.tab === "send") return renderReceiptForm(body);
    if (rc.tab === "mine") return renderMyReceipts(body);
    if (rc.tab === "queue") return renderReceiptQueue(body);
    if (rc.tab === "reports") return renderReceiptReports(body);
    if (rc.tab === "settings") return renderReceiptSettings(body);
  }

  // ---------- send one in ----------
  // Which "Paid with" choice a receipt matches: "card:0", "card:other", "personal" or "account"
  function paidKey(f, cards) {
    if (f.paid_with !== "card") return f.paid_with;
    if (f.otherCard) return "card:other";
    const i = cards.findIndex((c) => (c.name || "") === (f.card_name || "") && (!c.last4 || !f.card_last4 || c.last4 === f.card_last4));
    if (i >= 0) return "card:" + i;
    return f.card_name || f.card_last4 ? "card:other" : cards.length ? "card:0" : "card:other";
  }
  function renderReceiptForm(body) {
    const rc = state.rc;
    if (!rc.form) rc.form = blankReceipt();
    const f = rc.form;
    if (!rc.cards) { S.receiptCards().then((c) => { rc.cards = c || []; if (state.view === "receipts" && rc.tab === "send") renderReceiptForm(body); }); rc.cards = []; }
    const cards = rc.cards;
    const isBill = f.kind === "bill";
    const client = clientById(f.client_id);
    const forWhat = f.forWhat === "split" ? "split" : f.cost_type === "overhead" ? "supplies" : f.cost_type ? "client" : f.forWhat || "";
    const hasMic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const fileLabel = f.file ? f.file.name : f.photo_name || (f.photo_path ? "Photo added" : "");
    const isPdf = (f.file ? f.file.type : f.photo_type) === "application/pdf";
    const pk = paidKey(f, cards);
    const cardLabel = (c) => `${c.name || "Company card"}${c.last4 ? " (" + c.last4 + ")" : ""}`;
    body.innerHTML = `
      <div class="card">
        ${f.id ? `<p class="small muted" style="margin-top:0">Editing a receipt you sent in.</p>` : `<p class="small muted" style="margin-top:0">Send in every receipt and invoice here. Take a photo of the whole receipt, flat and in good light, or add a scan or the PDF the vendor emailed. Your name and the time are added for you.</p>`}
        <div class="tabs" role="radiogroup" aria-label="Receipt or invoice">
          <button type="button" data-kind="receipt" class="${!isBill ? "active" : ""}" role="radio" aria-checked="${!isBill}">Receipt</button>
          <button type="button" data-kind="bill" class="${isBill ? "active" : ""}" role="radio" aria-checked="${isBill}">Invoice</button>
        </div>
        <div class="field"><label>Photo, scan or PDF</label>
          <div class="btn-row rc-pick">
            <label class="btn" for="rcCam">📷 Take a photo</label>
            <label class="btn secondary" for="rcFile">Choose a file</label>
          </div>
          <input type="file" id="rcCam" accept="image/*" capture="environment" class="sr-file">
          <input type="file" id="rcFile" accept="image/*,application/pdf" class="sr-file">
          <div id="rcPreview" class="rc-preview">${f.previewUrl && !isPdf ? `<img src="${esc(f.previewUrl)}" alt="Receipt photo">` : ""}${fileLabel ? `<span class="small muted">${esc(fileLabel)}${f.id && !f.file ? " (choose a new file to replace it)" : ""}</span>` : `<span class="small muted">On a phone you can take a photo or pick a file. If you don't have the receipt yet, send the details now and add it when you do.</span>`}</div>
        </div>
        <div class="grid2">
          <div class="field"><label for="rcVendor">Vendor <span class="req">*</span></label>
            <input id="rcVendor" list="rcVendorList" value="${esc(f.vendor)}" placeholder="Home Depot, Armstrong…" autocomplete="off">
            <datalist id="rcVendorList"></datalist></div>
          <div class="field"><label for="rcAmount">Total ($) <span class="req">*</span></label>
            <input id="rcAmount" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(f.amount)}" placeholder="0.00">
            <label class="check small" style="margin-top:6px"><input type="checkbox" id="rcReturn" ${f.isReturn ? "checked" : ""}> This is a return or credit</label></div>
        </div>
        <div class="grid2">
          <div class="field"><label for="rcDate">Date of purchase <span class="req">*</span></label><input id="rcDate" type="date" value="${esc(f.purchase_date)}">
            <div class="hint">Change it if the ${isBill ? "invoice" : "receipt"} is from an earlier day.</div></div>
          <div class="field"><label for="rcRef">${isBill ? "Invoice number" : "Receipt or order number"}</label><input id="rcRef" value="${esc(f.ref_number)}" placeholder="Optional"></div>
        </div>
        <div class="grid2">
          <div class="field"><label for="rcPaid">Paid with <span class="req">*</span></label>
            <select id="rcPaid">
              <option value="" disabled ${!pk ? "selected" : ""}>Pick one</option>
              ${cards.map((c, i) => `<option value="card:${i}" ${pk === "card:" + i ? "selected" : ""}>${esc(cardLabel(c))}</option>`).join("")}
              <option value="card:other" ${pk === "card:other" ? "selected" : ""}>Another company card</option>
              <option value="personal" ${pk === "personal" ? "selected" : ""}>I paid for this - need reimbursement</option>
              ${isBill ? `<option value="account" ${pk === "account" ? "selected" : ""}>Not paid yet (invoice to pay)</option>` : ""}
            </select></div>
          ${pk === "card:other" ? `<div class="field"><label for="rcCard">Card, last 4 digits</label><input id="rcCard" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${esc(f.card_last4 || "")}"></div>` :
            isBill && pk === "account" ? `<div class="field"><label for="rcDue">Due date</label><input id="rcDue" type="date" value="${esc(f.due_date || "")}"></div>` : "<div></div>"}
        </div>
        <div class="field"><label class="check"><input type="checkbox" id="rcReimb" ${f.reimbursable || pk === "personal" ? "checked" : ""} ${pk === "personal" ? "disabled" : ""}> Reimbursable: pay me back for this</label>${pk === "personal" ? `<div class="hint">Marked reimbursable because you paid for it yourself.</div>` : ""}</div>
        <div class="field"><label>What's it for? <span class="req">*</span></label>
          <div class="rc-types two" role="radiogroup">
            <label class="rc-type ${forWhat === "client" ? "active" : ""}"><input type="radio" name="rcFor" value="client" ${forWhat === "client" ? "checked" : ""}><strong>A client</strong><span class="small muted">Materials, plants or services for one client</span></label>
            <label class="rc-type ${forWhat === "split" ? "active" : ""}"><input type="radio" name="rcFor" value="split" ${forWhat === "split" ? "checked" : ""}><strong>Split between clients</strong><span class="small muted">One receipt for more than one client</span></label>
            <label class="rc-type ${forWhat === "supplies" ? "active" : ""}"><input type="radio" name="rcFor" value="supplies" ${forWhat === "supplies" ? "checked" : ""}><strong>Field/Office Supplies</strong><span class="small muted">Not for one client: water, tools, office</span></label>
          </div>
        </div>
        ${forWhat === "client" ? `
        <div class="grid2">
          <div class="field"><label for="rcClient">Client <span class="req">*</span></label>
            <input id="rcClient" list="rcClientList" value="${esc(client ? client.name : f.clientTyped || "")}" placeholder="Start typing the client's name" autocomplete="off">
            <datalist id="rcClientList">${state.lists.clients.filter((c) => c.active && !isAdminClient(c)).map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div>
          <div class="field"><label for="rcProperty">Property</label>
            <input id="rcProperty" list="rcPropList" value="${esc(f.property || "")}" placeholder="Optional">
            <datalist id="rcPropList">${(client ? client.properties || [] : []).map((p) => `<option value="${esc(p)}">`).join("")}</datalist></div>
        </div>
        <div class="field"><label>Billing <span class="req">*</span></label>
          <div class="rc-types two" role="radiogroup">${RC_TYPES.map(([v, l, h]) => `<label class="rc-type ${f.cost_type === v ? "active" : ""}"><input type="radio" name="rcType" value="${v}" ${f.cost_type === v ? "checked" : ""}><strong>${esc(l)}</strong><span class="small muted">${esc(h)}</span></label>`).join("")}</div>
        </div>` : ""}
        ${forWhat === "split" ? splitEditorHTML(f) : ""}
        <div class="field" ${forWhat === "split" ? 'hidden' : ""}><label for="rcNotes">Reason for the purchase <span class="req">*</span></label>
          <div class="with-mic">
            <textarea id="rcNotes" maxlength="500" placeholder="Mulch and stakes for the front beds">${esc(f.notes)}</textarea>
            ${hasMic ? `<button type="button" class="mic" id="rcMic" title="Dictate" aria-label="Dictate">🎤</button>` : ""}
          </div></div>
        <div class="field"><label for="rcInvNote">Note for invoicing <span class="muted small">(optional)</span></label>
          <textarea id="rcInvNote" maxlength="500" rows="2" placeholder="Anything to check before this goes on an invoice, like counts to compare with a material log">${esc(f.invoice_note || "")}</textarea></div>
        <div id="rcErr" class="error-text" style="margin-bottom:10px"></div>
        <div class="btn-row">
          <button type="button" id="rcSave">${f.id ? "Save changes" : "Send in"}</button>
          <button type="button" class="secondary" id="rcClear">${f.id ? "Cancel" : "Clear"}</button>
        </div>
      </div>`;

    // Vendors already used, newest first, for quick picking
    S.listReceipts({ userId: isAdmin() ? "" : state.me.id }).then((rows) => {
      const seen = new Set();
      const names = [];
      rows.forEach((r) => { const k = r.vendor.toLowerCase(); if (!seen.has(k)) { seen.add(k); names.push(r.vendor); } });
      const dl = $("#rcVendorList");
      if (dl) dl.innerHTML = names.slice(0, 60).map((n) => `<option value="${esc(n)}">`).join("");
    }).catch(() => {});

    const redraw = (alreadyRead) => { if (!alreadyRead) readReceiptForm(); renderReceiptForm(body); };
    wireSplitEditor(body, redraw);
    $$("[data-kind]", body).forEach((b) => (b.onclick = () => {
      readReceiptForm();
      f.kind = b.dataset.kind;
      if (f.kind === "receipt" && f.paid_with === "account") { f.paid_with = ""; f.card_name = null; f.card_last4 = null; }
      renderReceiptForm(body);
    }));
    $("#rcPaid").onchange = () => {
      const was = f.paid_with;
      readReceiptForm();
      if (f.paid_with === "personal" && was !== "personal") f.reimbursable = true; // paid themselves: usually to be paid back
      if (f.paid_with !== "personal" && was === "personal") f.reimbursable = false;
      renderReceiptForm(body);
    };
    $$('input[name="rcType"], input[name="rcFor"]', body).forEach((r) => (r.onchange = () => redraw()));
    const cl = $("#rcClient");
    if (cl) cl.onchange = () => {
      const v = cl.value.trim().toLowerCase();
      const c = state.lists.clients.find((x) => x.name.toLowerCase() === v);
      readReceiptForm();
      if (c && c.properties && c.properties.length === 1 && !f.property) f.property = c.properties[0];
      if (c) renderReceiptForm(body);
    };
    const onPick = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 15 * 1024 * 1024) { toast("That file is over 15 MB. Take a new photo or send a smaller PDF.", true); return; }
      readReceiptForm();
      if (f.previewUrl && f.previewUrl.startsWith("blob:")) URL.revokeObjectURL(f.previewUrl);
      f.file = file;
      f.previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      renderReceiptForm(body);
    };
    $("#rcFile").onchange = onPick;
    $("#rcCam").onchange = onPick;
    if (hasMic) setupDictation($("#rcMic"), $("#rcNotes"));
    $("#rcSave").onclick = saveReceiptForm;
    $("#rcClear").onclick = () => {
      const wasEditing = !!f.id;
      rc.form = blankReceipt();
      if (wasEditing) { rc.tab = rc.returnTab || "mine"; }
      renderReceipts();
    };
    if (f.id && f.photo_path && !f.file && !f.previewUrl && f.photo_type !== "application/pdf") {
      S.receiptFileUrl(f.photo_path).then((u) => { if (u && state.rc.form === f) { f.previewUrl = u; const p = $("#rcPreview"); if (p) p.insertAdjacentHTML("afterbegin", `<img src="${esc(u)}" alt="Receipt photo">`); } }).catch(() => {});
    }
  }

  function readReceiptForm() {
    const f = state.rc && state.rc.form;
    if (!f || !$("#rcVendor")) return;
    const cards = state.rc.cards || [];
    f.vendor = $("#rcVendor").value;
    f.amount = $("#rcAmount").value;
    f.isReturn = $("#rcReturn").checked;
    f.purchase_date = $("#rcDate").value;
    if ($("#rcDue")) f.due_date = $("#rcDue").value;
    f.ref_number = $("#rcRef").value;
    const pv = $("#rcPaid").value;
    if (pv.startsWith("card:")) {
      f.paid_with = "card";
      const c = cards[Number(pv.slice(5))];
      if (c) { f.card_name = c.name || null; f.card_last4 = c.last4 || null; f.otherCard = false; }
      else { f.card_name = null; f.card_last4 = $("#rcCard") ? $("#rcCard").value.trim() : ""; f.otherCard = true; }
    } else { f.paid_with = pv || ""; f.card_name = null; f.card_last4 = null; f.otherCard = false; }
    f.reimbursable = f.paid_with === "personal" ? true : $("#rcReimb").checked;
    const fw = $('input[name="rcFor"]:checked');
    f.forWhat = fw ? fw.value : "";
    if (f.forWhat === "supplies") f.cost_type = "overhead";
    else if (f.forWhat === "split") { f.cost_type = ""; readSplitParts(f); }
    else if (f.forWhat === "client") {
      const t = $('input[name="rcType"]:checked');
      f.cost_type = t ? t.value : f.cost_type === "overhead" ? "" : f.cost_type;
    } else f.cost_type = "";
    if ($("#rcClient")) {
      const v = $("#rcClient").value.trim().toLowerCase();
      const c = state.lists.clients.find((x) => x.name.toLowerCase() === v);
      f.client_id = c ? c.id : null;
      f.clientTyped = $("#rcClient").value.trim();
      f.property = $("#rcProperty").value;
    }
    f.notes = $("#rcNotes").value;
    if (f.forWhat !== "split" && !f.notes.trim() && f.parts[0] && f.parts[0].notes) f.notes = f.parts[0].notes; // leaving a split keeps the first reason
    f.invoice_note = $("#rcInvNote") ? $("#rcInvNote").value : f.invoice_note;
  }

  // Fingerprint of the file, so the same photo sent twice is caught
  async function fileHash(file) {
    try {
      if (!(window.crypto && crypto.subtle)) return null;
      const buf = await file.arrayBuffer();
      const h = await crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch (e) { return null; }
  }
  // Phone photos are shrunk to 2000 pixels so they upload quickly on weak signal and stay readable
  async function shrinkPhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 700000) return file;
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch (e) { return file; }
  }
  const matchLine = (m) => `${m.other.vendor} ${signedMoney(Number(m.other.amount))} on ${shortDate(m.other.purchase_date)}${m.other.sent_by || m.other.person_name ? `, sent in by ${m.other.sent_by || m.other.person_name}` : ""} (${m.reason.toLowerCase()})`;

  async function saveReceiptForm() {
    readReceiptForm();
    const f = state.rc.form;
    const err = $("#rcErr");
    err.textContent = "";
    const problems = [];
    if (!f.vendor.trim()) problems.push("Add the vendor.");
    if (!(Number(f.amount) > 0)) problems.push("Add the total.");
    if (!f.purchase_date) problems.push("Pick the date.");
    if (!f.forWhat && !f.cost_type) problems.push("Choose a client, a split, or Field/Office Supplies.");
    if (f.forWhat === "client" && !f.client_id) problems.push(f.clientTyped ? `No client called "${f.clientTyped}". Pick one from the list.` : "Choose the client.");
    if (f.forWhat === "client" && !f.cost_type) problems.push("Choose Billable or Estimated job.");
    if (f.forWhat === "split") {
      if (f.parts.length < 2) problems.push("A split needs at least 2 clients.");
      f.parts.forEach((p, i) => {
        if (!p.client_id) problems.push(p.clientTyped ? `No client called "${p.clientTyped}". Pick one from the list.` : `Choose client ${i + 1}.`);
        if (!(Number(p.amount) > 0)) problems.push(`Add the amount for client ${i + 1}.`);
        if (!String(p.notes || "").trim()) problems.push(`Add the reason for client ${i + 1}.`);
      });
      const left = cents(f.amount) - f.parts.reduce((n, p) => n + cents(p.amount), 0);
      if (Number(f.amount) > 0 && left !== 0) problems.push(`The split has to add up to the total: ${splitLeftText(cents(f.amount), left).replace("✓ ", "")}`);
    }
    if (!f.paid_with) problems.push("Pick what it was paid with.");
    if (f.paid_with === "card" && f.card_last4 && !/^\d{4}$/.test(f.card_last4)) problems.push("Card: use the last 4 digits.");
    if (f.forWhat !== "split" && !String(f.notes || "").trim()) problems.push("Add the reason for the purchase.");
    if (problems.length) { err.textContent = problems.join(" "); return; }
    const days = (parseISO(today()) - parseISO(f.purchase_date)) / 86400000;
    if (days < 0 && !(await confirmBox("Future date?", `This is dated ${niceDate(f.purchase_date)}, which is in the future. Send it anyway?`, "Send anyway"))) return;

    const btn = $("#rcSave");
    btn.disabled = true;
    try {
      const amount = (f.isReturn ? -1 : 1) * Math.abs(Number(f.amount));
      const hash = f.file ? await fileHash(f.file) : f.photo_hash;
      const row = {
        id: f.id || undefined, kind: f.kind, vendor: f.vendor.trim(), amount, purchase_date: f.purchase_date, due_date: f.kind === "bill" && f.paid_with === "account" ? f.due_date || null : null,
        paid_with: f.paid_with, card_name: f.paid_with === "card" ? f.card_name || null : null, card_last4: f.paid_with === "card" ? f.card_last4 || null : null,
        reimbursable: !!f.reimbursable, ref_number: (f.ref_number || "").trim() || null,
        cost_type: f.cost_type, client_id: f.cost_type === "overhead" ? null : f.client_id, property: f.cost_type === "overhead" ? null : (f.property || "").trim() || null,
        notes: (f.notes || "").trim() || null, photo_hash: hash || null, invoice_note: (f.invoice_note || "").trim() || null,
      };
      const isSplit = f.forWhat === "split";
      const siblingIds = f.parts.map((p) => p.id).concat(f.removedParts.map((p) => p.id)).filter(Boolean);
      if (isSplit) { row.cost_type = f.parts[0].cost_type; row.client_id = f.parts[0].client_id; row.property = null; }
      // Has this already been sent in? (by anyone)
      let matches = [];
      try {
        const cands = await S.receiptCandidates({ amount, purchase_date: f.purchase_date, ref_number: row.ref_number, photo_hash: hash, excludeId: f.id });
        matches = window.ReceiptMatch.matchesFor({ ...row, id: f.id || "new" }, cands.filter((c) => !siblingIds.includes(c.id)));
      } catch (e) { console.warn("Duplicate check skipped", e); }
      if (matches.length) {
        const ok = await new Promise((resolve) => modal(`
          <h2>Already sent in?</h2>
          <p>This looks like ${matches.length === 1 ? "a receipt" : "receipts"} already in the app:</p>
          <ul>${matches.slice(0, 5).map((m) => `<li>${esc(matchLine(m))}</li>`).join("")}</ul>
          <p class="small muted">If it's a different purchase, send it anyway and the office will check. If it's the same one, there's nothing more to do.</p>
          <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-no>Don't send</button><button data-yes>Send anyway</button></div>`,
        (m, close) => { $("[data-yes]", m).onclick = () => { close(); resolve(true); }; $("[data-no]", m).onclick = () => { close(); resolve(false); }; }));
        if (!ok) { btn.disabled = false; return; }
      }
      if (f.file) {
        const upload = await shrinkPhoto(f.file);
        btn.textContent = "Uploading…";
        row.photo_path = await S.uploadReceiptFile(upload);
        row.photo_name = f.file.name;
        row.photo_type = upload.type || f.file.type || null;
      }
      const wasEditing = !!f.id;
      let id;
      if (isSplit) {
        // One row per client, all sharing the photo and the receipt total
        const group = f.split_group || (crypto.randomUUID ? crypto.randomUUID() : null);
        if (!group) throw new Error("This browser can't split receipts. Try Chrome or Safari.");
        const sign = f.isReturn ? -1 : 1;
        if (f.id && !f.parts.some((p) => p.id)) f.parts[0].id = f.id; // a single receipt being split keeps its row as the first part
        for (const p of f.parts) {
          const partId = await S.saveReceipt({ ...row, id: p.id || undefined, client_id: p.client_id, cost_type: p.cost_type, property: null, notes: String(p.notes || "").trim() || null,
            amount: sign * Math.abs(Number(p.amount)), split_group: group, split_total: amount }, isAdmin());
          if (!id) id = partId;
        }
        for (const p of f.removedParts) if (p.id) await S.deleteReceipt({ id: p.id, photo_path: null }, true);
      } else {
        if (f.split_group) { row.split_group = null; row.split_total = null; for (const p of f.parts.slice(1).concat(f.removedParts)) if (p.id) await S.deleteReceipt({ id: p.id, photo_path: null }, true); }
        id = await S.saveReceipt(row, isAdmin());
      }
      if (wasEditing && f.file && f.photo_path && f.photo_path !== row.photo_path) { /* old file is kept for the record */ }
      try { if (row.paid_with === "card") localStorage.setItem(LAST_CARD_KEY, JSON.stringify({ name: row.card_name, last4: row.card_last4 })); } catch (e) { /* ignore */ }
      if (f.previewUrl && f.previewUrl.startsWith("blob:")) URL.revokeObjectURL(f.previewUrl);
      state.rc.form = blankReceipt();
      state.rc.all = null;
      if (wasEditing) { toast("Changes saved."); state.rc.tab = state.rc.returnTab || "mine"; renderReceipts(); return; }
      renderReceipts();
      try {
        const res = await S.notifyReceipt(id, matches.map(matchLine));
        toast(res && res.sent ? "Sent in. The office has been emailed." : "Sent in.");
      } catch (e) {
        toast(`Sent in and saved. The email to the office didn't go out: ${S.friendlyError(e)}`, true);
      }
    } catch (e) {
      btn.disabled = false;
      btn.textContent = f.id ? "Save changes" : "Send in";
      err.textContent = S.friendlyError(e);
    }
  }

  async function editReceipt(r, returnTab) {
    if (r.split_group) {
      let parts = [];
      try { parts = await S.listSplit(r.split_group); } catch (e) { return fail(e); }
      const first = parts[0] || r;
      state.rc.form = {
        ...blankReceipt(), id: first.id, kind: first.kind, vendor: first.vendor, amount: Math.abs(first.split_total != null ? first.split_total : first.amount).toFixed(2), isReturn: first.amount < 0,
        purchase_date: first.purchase_date, due_date: first.due_date || "", paid_with: first.paid_with, card_name: first.card_name, card_last4: first.card_last4 || "", ref_number: first.ref_number || "",
        reimbursable: !!first.reimbursable, forWhat: "split", cost_type: "", notes: first.notes || "", invoice_note: first.invoice_note || "",
        photo_path: first.photo_path, photo_name: first.photo_name, photo_type: first.photo_type, photo_hash: first.photo_hash, split_group: first.split_group,
        parts: parts.map((p) => ({ id: p.id, client_id: p.client_id, clientTyped: p.client_name, amount: Math.abs(p.amount).toFixed(2), cost_type: p.cost_type, notes: p.notes || "" })),
      };
      state.rc.tab = "send";
      state.rc.returnTab = returnTab;
      return renderReceipts();
    }
    state.rc.form = {
      ...blankReceipt(), id: r.id, kind: r.kind, vendor: r.vendor, amount: Math.abs(r.amount).toFixed(2), isReturn: r.amount < 0,
      purchase_date: r.purchase_date, due_date: r.due_date || "", paid_with: r.paid_with, card_name: r.card_name, card_last4: r.card_last4 || "", ref_number: r.ref_number || "",
      reimbursable: !!r.reimbursable, forWhat: r.cost_type === "overhead" ? "supplies" : "client", cost_type: r.cost_type, client_id: r.client_id, property: r.property || "", notes: r.notes || "", invoice_note: r.invoice_note || "",
      photo_path: r.photo_path, photo_name: r.photo_name, photo_type: r.photo_type, photo_hash: r.photo_hash,
    };
    state.rc.tab = "send";
    state.rc.returnTab = returnTab;
    renderReceipts();
  }

  function receiptLine(r, opts = {}) {
    const flags = opts.flags || [];
    return `<div class="entry">
      <div style="min-width:0">
        <div class="title">${esc(r.vendor)}${r.kind === "bill" ? ' <span class="badge new">Invoice</span>' : ""} ${rcStatusBadge(r)}${r.reimbursable ? ` <span class="badge ${r.reimbursed_at ? "approved" : "new"}">${r.reimbursed_at ? "Reimbursed" : "Reimbursable"}</span>` : ""}${flags.length ? ' <span class="badge oneoff">Possible duplicate</span>' : ""}</div>
        <div class="desc">${r.cost_type === "overhead" ? "Field/Office Supplies" : `${esc(r.client_name)} · ${esc(rcTypeLabel(r.cost_type))}`}${r.split_group ? ` <span class="badge new">${esc(splitNote(r))}</span>` : ""}${r.notes ? ` · ${esc(r.notes)}` : ""}</div>
        ${r.invoice_note ? `<div class="small" style="margin-top:2px"><strong>For invoicing:</strong> ${esc(r.invoice_note)}</div>` : ""}
        <div class="meta">${[shortDate(r.purchase_date), paidText(r), r.ref_number ? "#" + r.ref_number : "", `Sent in ${new Date(r.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, opts.showPerson ? r.person_name : "", r.photo_path ? "" : "No photo"].filter(Boolean).map(esc).join(" · ")}</div>
        ${opts.actions ? `<div class="btn-row" style="margin-top:6px">${r.photo_path ? `<button type="button" class="ghost small" data-rview="${esc(r.id)}">View photo</button>` : ""}${r.status === "to_review" || isAdmin() ? `<button type="button" class="secondary small" data-redit="${esc(r.id)}">Edit</button><button type="button" class="danger small" data-rdel="${esc(r.id)}">Delete</button>` : `<span class="small muted">Already handled by the office. Ask an admin if it needs changing.</span>`}</div>` : ""}
      </div>
      <div class="hrs">${signedMoney(r.amount)}</div>
    </div>`;
  }

  const isPdf = (r) => r.photo_type === "application/pdf" || /\.pdf$/i.test(r.photo_path || "");
  async function openReceiptFile(r) {
    try {
      const url = await S.receiptFileUrl(r.photo_path);
      if (!url) return toast("The photo isn't available (demo mode keeps only small photos).", true);
      if (r.photo_type === "application/pdf" || /\.pdf$/i.test(r.photo_path)) { window.open(url, "_blank", "noopener"); return; }
      modal(`<h2>${esc(r.vendor)} · ${esc(signedMoney(r.amount))}</h2><img src="${esc(url)}" alt="Receipt" style="width:100%;border-radius:8px"><div class="btn-row" style="justify-content:flex-end;margin-top:12px"><a class="btn secondary" href="${esc(url)}" target="_blank" rel="noopener">Open full size</a><button data-close>Close</button></div>`,
        (m, close) => { $("[data-close]", m).onclick = close; });
    } catch (e) { fail(e); }
  }

  // Upload an edited receipts sheet: show what would change, then save it
  function receiptUploadModal(loadCurrent, after) {
    modal(`
      <h2>Upload changes</h2>
      <p class="small muted">Choose a receipts sheet you downloaded from the app and edited. Nothing is saved until you check the changes and tap Save.</p>
      <div class="field"><label for="ruFile">File (.xlsx)</label><input id="ruFile" type="file" accept=".xlsx"></div>
      <div id="ruInfo" class="small"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-close>Cancel</button><button data-go disabled>Save changes</button></div>`,
    (m, close) => {
      let result = null;
      $("[data-close]", m).onclick = close;
      $("#ruFile", m).onchange = async (ev) => {
        const file = ev.target.files[0];
        const info = $("#ruInfo", m), go = $("[data-go]", m);
        result = null; go.disabled = true; info.innerHTML = "";
        if (!file) return;
        info.textContent = "Reading…";
        try {
          const buf = await file.arrayBuffer();
          let sheets;
          try { sheets = await XlsxLite.read(buf); } catch (e) { throw new Error("That file couldn't be read. Save it as an Excel workbook (.xlsx) and try again."); }
          const rows = ReceiptSheet.parse(sheets);
          const current = await loadCurrent();
          result = ReceiptSheet.diff(rows, current, state.lists.clients, { admin: isAdmin() });
          const { changes, skipped, unchanged } = result;
          info.innerHTML = `
            <p><strong>${changes.length ? `${changes.length} ${changes.length === 1 ? "receipt" : "receipts"} will change` : "Nothing to change"}</strong>${unchanged ? ` · ${unchanged} unchanged` : ""}${skipped.length ? ` · ${skipped.length} can't be changed` : ""}</p>
            ${changes.length ? `<div class="rc-up-list">${changes.map((c) => `<div class="rc-up"><strong>${esc(c.r.vendor)} ${esc(signedMoney(c.r.amount))}</strong> <span class="muted">${esc(shortDate(c.r.purchase_date))}${isAdmin() ? `, ${esc(c.r.person_name || "")}` : ""}</span>
              <ul>${c.fields.map((f) => `<li>${esc(f.label)}: <span class="muted">${esc(String(f.from))}</span> → <strong>${esc(String(f.to))}</strong></li>`).join("")}</ul></div>`).join("")}</div>` : ""}
            ${skipped.length ? `<p style="margin-top:10px"><strong>Can't be changed:</strong></p><ul>${skipped.map((x) => `<li>${esc(x.vendor)}${x.date ? ` (${esc(shortDate(x.date))})` : ""}: ${esc(x.why)}</li>`).join("")}</ul>` : ""}`;
          go.disabled = !changes.length;
          go.textContent = changes.length ? `Save ${changes.length} ${changes.length === 1 ? "change" : "changes"}` : "Save changes";
        } catch (e) { result = null; info.innerHTML = `<span class="error-text">${esc(e.message || S.friendlyError(e))}</span>`; }
      };
      $("[data-go]", m).onclick = async () => {
        if (!result || !result.changes.length) return;
        const go = $("[data-go]", m);
        go.disabled = true; go.textContent = "Saving…";
        let saved = 0; const failed = [];
        for (const c of result.changes) {
          try { await S.saveReceipt(ReceiptSheet.toSave(c.r, c.patch), isAdmin()); saved++; }
          catch (e) { failed.push(`${c.r.vendor}: ${S.friendlyError(e)}`); }
        }
        state.rc.all = null;
        close();
        if (failed.length) toast(`${saved} saved. ${failed.length} didn't save: ${failed.join("; ")}`, true);
        else toast(`${saved} ${saved === 1 ? "receipt" : "receipts"} updated.`);
        if (after) after();
      };
    });
  }

  async function renderMyReceipts(body) {
    const yr = state.rc.myYear || String(new Date().getFullYear());
    body.innerHTML = `
      <div class="card">
        <h2>My receipts in a spreadsheet</h2>
        <p class="small muted">Download your receipts for a year as an Excel sheet. If you fix something in the sheet, upload it here and the changes go into the app. You'll see every change before it's saved.</p>
        <div class="btn-row"><select id="rcMyYear" style="width:auto" aria-label="Year">${yearOptions().replace(`value="${yr}"`, `value="${yr}" selected`)}</select>
          <button type="button" id="rcMyDl">Download Excel</button>
          <button type="button" class="secondary" id="rcMyUp">Upload changes</button></div>
      </div>
      <div class="card"><h2>Sent in by me</h2><div id="rcMine" class="muted">Loading…</div></div>`;
    let rows = [];
    $("#rcMyYear").onchange = (e) => { state.rc.myYear = e.target.value; };
    $("#rcMyDl").onclick = () => {
      const y = $("#rcMyYear").value;
      const mine = rows.filter((r) => r.purchase_date.slice(0, 4) === y);
      if (!mine.length) return toast(`You have no receipts dated in ${y}.`);
      Exports.exportReceiptSheet(mine, { title: `Receipts: ${state.me.full_name || ""}`, subtitle: `${y} · edit the white columns, then upload this file in the app`, filename: `Harmony Horticulture Receipts ${state.me.full_name || ""} ${y}.xlsx` }).catch(fail);
    };
    $("#rcMyUp").onclick = () => receiptUploadModal(async () => S.listReceipts({ userId: state.me.id }), () => renderMyReceipts(body));
    try { rows = await S.listReceipts({ userId: state.me.id }); } catch (e) { $("#rcMine").textContent = S.friendlyError(e); return; }
    const box = $("#rcMine");
    if (!box) return;
    box.classList.remove("muted");
    box.innerHTML = rows.length ? rows.map((r) => receiptLine(r, { actions: true })).join("") : `<p class="muted">Nothing sent in yet.</p>`;
    wireReceiptButtons(box, rows, "mine");
  }
  function wireReceiptButtons(root, rows, returnTab) {
    const find = (id) => rows.find((r) => r.id === id);
    $$("[data-rview]", root).forEach((b) => (b.onclick = () => openReceiptFile(find(b.dataset.rview))));
    $$("[data-redit]", root).forEach((b) => (b.onclick = () => editReceipt(find(b.dataset.redit), returnTab)));
    $$("[data-rdel]", root).forEach((b) => (b.onclick = async () => {
      const r = find(b.dataset.rdel);
      if (!(await confirmBox("Delete receipt?", `${r.vendor} ${signedMoney(r.split_group ? r.split_total : r.amount)} on ${niceDate(r.purchase_date)}.${r.split_group ? " This deletes every client's part of the split." : ""} This can't be undone.`, "Delete"))) return;
      try { await S.deleteReceipt(r); state.rc.all = null; toast("Deleted."); renderReceipts(); } catch (e) { fail(e); }
    }));
  }

  // ---------- admin: review queue ----------
  // Every receipt plus the time entries around them, with likely duplicates worked out
  async function loadReceiptData() {
    const all = await S.listReceipts({});
    let entries = [];
    if (all.length) {
      const dates = all.map((r) => r.purchase_date).sort();
      try { entries = await S.listEntries({ from: addDays(dates[0], -1), to: addDays(dates[dates.length - 1], 1) }); } catch (e) { entries = []; }
    }
    const dups = window.ReceiptMatch.findDuplicates(all);
    const overlaps = window.ReceiptMatch.materialOverlaps(all, entries);
    state.rc.all = { all, dups, overlaps };
    return state.rc.all;
  }

  async function renderReceiptQueue(body) {
    const q = state.rc.queue;
    const client = clientById(q.clientId);
    body.innerHTML = `
      <div class="card">
        <div class="grid4">
          <div class="field"><label for="rqStatus">Status</label>
            <select id="rqStatus">${[["to_review", "To review"], ["entered", "Complete"], ["duplicate", "Set aside as duplicates"], ["", "All"]].map(([v, l]) => `<option value="${v}" ${q.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="field"><label for="rqType">Type</label>
            <select id="rqType"><option value="">All types</option>${RC_ALL_TYPES.map(([v, l]) => `<option value="${v}" ${q.type === v ? "selected" : ""}>${l}</option>`).join("")}<option value="bills" ${q.type === "bills" ? "selected" : ""}>Invoices only</option><option value="unbilled" ${q.type === "unbilled" ? "selected" : ""}>Billable, not billed yet</option><option value="reimb" ${q.type === "reimb" ? "selected" : ""}>Reimbursable, not paid back</option></select></div>
          <div class="field"><label for="rqPerson">Sent in by</label>
            <select id="rqPerson"><option value="">All people</option>${state.profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === q.userId ? "selected" : ""}>${esc(p.full_name || p.email)}</option>`).join("")}</select></div>
          <div class="field"><label for="rqClient">Client</label>
            <input id="rqClient" list="rqClientList" placeholder="All clients" value="${esc(client ? client.name : "")}">
            <datalist id="rqClientList">${state.lists.clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div>
        </div>
        <div class="grid4">
          <div class="field"><label for="rqFrom">From</label><input type="date" id="rqFrom" value="${esc(q.from)}"></div>
          <div class="field"><label for="rqTo">To</label><input type="date" id="rqTo" value="${esc(q.to)}"></div>
          <div class="field" style="align-self:end"><label class="check"><input type="checkbox" id="rqDups" ${q.dupsOnly ? "checked" : ""}> Only possible duplicates</label></div>
        </div>
      </div>
      <div class="stat-row" id="rqStats"></div>
      <div class="card">
        <div class="btn-row" style="margin-bottom:12px">
          <button type="button" id="rqEntered">Mark complete</button>
          <button type="button" class="secondary" id="rqBilled">Mark billed to client</button>
          <button type="button" class="secondary" id="rqReimb">Mark reimbursed</button>
          <span style="flex:1"></span>
          <button type="button" class="secondary" id="rqQb">QuickBooks sheet with photos</button>
          <button type="button" class="secondary" id="rqPhotos">Download photos</button>
          <button type="button" class="secondary" id="rqDownload">Download this list</button>
        </div>
        <div class="table-wrap" id="rqTable"><p class="muted">Loading…</p></div>
      </div>`;
    const reload = () => renderReceiptQueue(body);
    $("#rqStatus").onchange = (e) => { q.status = e.target.value; reload(); };
    $("#rqType").onchange = (e) => { q.type = e.target.value; reload(); };
    $("#rqPerson").onchange = (e) => { q.userId = e.target.value; reload(); };
    $("#rqFrom").onchange = (e) => { q.from = e.target.value; reload(); };
    $("#rqTo").onchange = (e) => { q.to = e.target.value; reload(); };
    $("#rqDups").onchange = (e) => { q.dupsOnly = e.target.checked; reload(); };
    $("#rqClient").onchange = (e) => {
      const v = e.target.value.trim().toLowerCase();
      const c = state.lists.clients.find((x) => x.name.toLowerCase() === v);
      if (v && !c) { toast("No client found with that name.", true); return; }
      q.clientId = c ? c.id : ""; reload();
    };

    let data;
    try { data = state.rc.all || (await loadReceiptData()); } catch (e) { $("#rqTable").textContent = S.friendlyError(e); return; }
    if (state.view !== "receipts" || state.rc.tab !== "queue") return;
    const { all, dups, overlaps } = data;
    const flagsOf = (r) => dups.byId[r.id] || [];
    let rows = all.filter((r) =>
      (!q.status || r.status === q.status) &&
      (!q.type || (q.type === "bills" ? r.kind === "bill" : q.type === "unbilled" ? r.cost_type === "billable" && !r.billed_at && r.status !== "duplicate" : q.type === "reimb" ? r.reimbursable && !r.reimbursed_at && r.status !== "duplicate" : r.cost_type === q.type)) &&
      (!q.userId || r.user_id === q.userId) &&
      (!q.clientId || r.client_id === Number(q.clientId)) &&
      (!q.from || r.purchase_date >= q.from) && (!q.to || r.purchase_date <= q.to) &&
      (!q.dupsOnly || flagsOf(r).length));
    state.rc.shown = rows;

    const live = all.filter((r) => r.status !== "duplicate");
    const toReview = live.filter((r) => r.status === "to_review");
    const unbilled = live.filter((r) => r.cost_type === "billable" && !r.billed_at);
    const sum = (l) => l.reduce((s, r) => s + r.amount, 0);
    $("#rqStats").innerHTML = `
      <div class="stat"><div class="label">To review</div><div class="num">${toReview.length}</div><div class="small muted">${money(sum(toReview))}</div></div>
      <div class="stat" style="border-left-color:${dups.pairs.length ? "var(--pink)" : "var(--leaf)"}"><div class="label">Possible duplicates</div><div class="num">${dups.pairs.length}</div><div class="small muted">pairs to check</div></div>
      <div class="stat"><div class="label">Billable, not billed yet</div><div class="num">${money(sum(unbilled))}</div><div class="small muted">${unbilled.length} receipts</div></div>
      <div class="stat"><div class="label">Showing</div><div class="num">${rows.length}</div><div class="small muted">${money(sum(rows))}</div></div>`;

    $("#rqTable").innerHTML = rows.length ? `
      <table>
        <thead><tr><th><input type="checkbox" id="rqAll" aria-label="Select all"></th><th>Photo</th><th>Date</th><th>Vendor</th><th class="num">Amount</th><th>Client</th><th>Type</th><th>Paid with</th><th>Sent in by</th><th>Check</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows.map((r) => {
          const fl = flagsOf(r), ov = overlaps[r.id];
          return `<tr>
          <td><input type="checkbox" class="rqSel" value="${esc(r.id)}" aria-label="Select receipt"></td>
          <td>${r.photo_path ? `<button type="button" class="rc-thumb" data-thumb="${esc(r.id)}" title="Click to see it larger" aria-label="See the photo larger">${isPdf(r) ? "PDF" : ""}</button>` : '<span class="small muted">None</span>'}</td>
          <td style="white-space:nowrap">${esc(shortDate(r.purchase_date))}</td>
          <td>${esc(r.vendor)}${r.kind === "bill" ? ' <span class="badge new">Invoice</span>' : ""}${r.ref_number ? `<div class="small muted">#${esc(r.ref_number)}</div>` : ""}<div class="small muted">${esc(r.notes || "")}</div>${r.invoice_note ? `<div class="small"><strong>For invoicing:</strong> ${esc(r.invoice_note)}</div>` : ""}</td>
          <td class="num" style="white-space:nowrap">${esc(signedMoney(r.amount))}</td>
          <td>${r.cost_type === "overhead" ? '<span class="muted">Field/Office Supplies</span>' : esc(r.client_name)}${r.split_group ? `<div><span class="badge new">${esc(splitNote(r))}</span></div>` : ""}${r.property && r.property !== r.client_name ? `<div class="small muted">${esc(r.property)}</div>` : ""}</td>
          <td>${r.cost_type === "overhead" ? "" : esc(rcTypeLabel(r.cost_type))}${r.billed_at ? `<div class="small muted">Billed ${esc(shortDate(r.billed_at))}</div>` : ""}</td>
          <td class="small">${esc(paidText(r))}${r.reimbursable ? `<div><span class="badge ${r.reimbursed_at ? "approved" : "new"}">${r.reimbursed_at ? "Reimbursed" : "Reimbursable"}</span></div>` : ""}</td>
          <td>${esc(r.person_name)}<div class="small muted">${esc(new Date(r.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</div></td>
          <td>${fl.length ? `<span class="badge oneoff" title="${esc(fl.map((m) => m.reason).join("; "))}">Possible duplicate</span>` : ""}${ov ? ` <span class="badge new" title="Materials also logged on a time entry">Materials logged too</span>` : ""}${r.photo_path ? "" : ' <span class="badge sent">No photo</span>'}</td>
          <td>${rcStatusBadge(r)}${r.qb_entered_at ? `<div class="small muted">${esc(shortDate(r.qb_entered_at))}</div>` : ""}</td>
          <td><button type="button" class="ghost small" data-open="${esc(r.id)}">Open</button></td>
        </tr>`; }).join("")}</tbody>
      </table>` : `<p class="muted">${q.status === "to_review" && !q.type && !q.userId && !q.clientId && !q.dupsOnly ? "Nothing to review. You're all caught up." : "No receipts match these filters."}</p>`;

    const selected = () => $$(".rqSel:checked").map((c) => c.value);
    // Thumbnails: click one to see it larger
    $$("[data-thumb]", $("#rqTable")).forEach((b) => (b.onclick = () => openReceiptFile(all.find((r) => r.id === b.dataset.thumb))));
    const imgRows = rows.filter((r) => r.photo_path && !isPdf(r));
    if (imgRows.length) S.receiptFileUrls(imgRows.map((r) => r.photo_path)).then((urls) => {
      imgRows.forEach((r) => { const b = $(`[data-thumb="${r.id}"]`); if (b && urls[r.photo_path]) b.innerHTML = `<img src="${esc(urls[r.photo_path])}" alt="" loading="lazy">`; });
    }).catch(() => {});
    const allBox = $("#rqAll");
    if (allBox) allBox.onchange = () => $$(".rqSel").forEach((c) => (c.checked = allBox.checked));
    $$("[data-open]", $("#rqTable")).forEach((b) => (b.onclick = () => receiptDetail(all.find((r) => r.id === b.dataset.open))));
    $("#rqEntered").onclick = () => {
      const ids = selected();
      if (!ids.length) return toast("Tick the receipts you've entered in QuickBooks first.");
      const already = all.filter((r) => ids.includes(r.id) && r.status === "entered");
      const flagged = all.filter((r) => ids.includes(r.id) && flagsOf(r).length && r.status === "to_review");
      markEnteredModal(ids.filter((id) => !already.some((r) => r.id === id)), already.length, flagged.length);
    };
    $("#rqBilled").onclick = async () => {
      const ids = selected();
      const pick = all.filter((r) => ids.includes(r.id) && r.cost_type === "billable" && !r.billed_at && r.status !== "duplicate");
      if (!pick.length) return toast("Tick billable receipts that aren't billed yet.");
      if (!(await confirmBox("Mark billed?", `${pick.length} billable ${pick.length === 1 ? "receipt" : "receipts"} (${money(sum(pick))}) will be marked as billed to the client today, so ${pick.length === 1 ? "it drops" : "they drop"} off the unbilled report.`, "Mark billed"))) return;
      try { await S.updateReceipts(pick.map((r) => r.id), { billed_at: today() }); state.rc.all = null; toast("Marked billed."); reload(); } catch (e) { fail(e); }
    };
    $("#rqPhotos").onclick = async () => {
      const pick = all.filter((r) => selected().includes(r.id) && r.photo_path);
      if (!pick.length) return toast("Tick the receipts whose photos you want first.");
      toast(`Downloading ${pick.length} ${pick.length === 1 ? "file" : "files"}…`);
      for (const r of pick) { await downloadReceiptFile(r); await new Promise((res) => setTimeout(res, 400)); }
    };
    $("#rqReimb").onclick = async () => {
      const ids = selected();
      const pick = all.filter((r) => ids.includes(r.id) && r.reimbursable && !r.reimbursed_at && r.status !== "duplicate");
      if (!pick.length) return toast("Tick reimbursable receipts that haven't been paid back yet.");
      if (!(await confirmBox("Mark reimbursed?", `${pick.length} ${pick.length === 1 ? "receipt" : "receipts"} (${money(sum(pick))}) will be marked as paid back today, so ${pick.length === 1 ? "it drops" : "they drop"} off the reimbursable report.`, "Mark reimbursed"))) return;
      try { await S.updateReceipts(pick.map((r) => r.id), { reimbursed_at: today() }); state.rc.all = null; toast("Marked reimbursed."); reload(); } catch (e) { fail(e); }
    };
    $("#rqQb").onclick = async () => {
      const ids = selected();
      const pick = ids.length ? all.filter((r) => ids.includes(r.id)) : rows;
      if (!pick.length) return toast("No receipts to put in the sheet.");
      const btn = $("#rqQb"); btn.disabled = true; btn.textContent = "Building…";
      try { await downloadQbSheet(pick, ids.length ? `${pick.length} ticked` : receiptFilterText()); }
      catch (e) { fail(e); }
      finally { btn.disabled = false; btn.textContent = "QuickBooks sheet with photos"; }
    };
    $("#rqDownload").onclick = () => Exports.exportReceipts(rows, { title: "Receipts", subtitle: receiptFilterText(), filename: `Harmony Horticulture Receipts ${today()}.xlsx`, flags: dups.byId, overlaps }).catch(fail);
  }
  function receiptFilterText() {
    const q = state.rc.queue;
    const c = clientById(q.clientId);
    return [q.status ? RC_STATUS[q.status][0] : "All", q.type ? (q.type === "bills" ? "Invoices" : q.type === "unbilled" ? "Billable, not billed yet" : q.type === "reimb" ? "Reimbursable, not paid back" : rcTypeLabel(q.type)) : "", c ? c.name : "", q.from || q.to ? `${q.from || "start"} to ${q.to || "today"}` : ""].filter(Boolean).join(" · ");
  }

  function markEnteredModal(ids, alreadyCount, flaggedCount, one) {
    if (!ids.length) return toast("Those are already marked as entered in QuickBooks.");
    modal(`
      <h2>Mark complete</h2>
      ${one ? `<p><strong>${esc(one.vendor)} · ${esc(signedMoney(one.amount))}</strong><br><span class="small muted">${esc(niceDate(one.purchase_date))} · ${esc(one.cost_type === "overhead" ? "Field/Office Supplies" : one.client_name)} · ${esc(one.person_name)}</span></p>` : ""}
      <p class="small muted">Marks ${ids.length} ${ids.length === 1 ? "receipt" : "receipts"} as keyed into QuickBooks, so nobody enters ${ids.length === 1 ? "it" : "them"} again. The app doesn't send anything to QuickBooks.</p>
      ${alreadyCount ? `<p class="small">${alreadyCount} of the ones you ticked ${alreadyCount === 1 ? "is" : "are"} already marked and will be left as they are.</p>` : ""}
      ${flaggedCount ? `<p class="small" style="color:#A3125A"><strong>${flaggedCount} ${flaggedCount === 1 ? "is" : "are"} flagged as a possible duplicate.</strong> Open ${flaggedCount === 1 ? "it" : "them"} first to check, unless you've already looked.</p>` : ""}
      <div class="field"><label for="meDate">Date entered in QuickBooks</label><input type="date" id="meDate" value="${today()}"></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-close>Cancel</button><button data-go>Mark complete</button></div>`,
    (m, close) => {
      $("[data-close]", m).onclick = close;
      $("[data-go]", m).onclick = async () => {
        try {
          await S.updateReceipts(ids, { status: "entered", qb_entered_at: $("#meDate", m).value || today() });
          close(); state.rc.all = null; toast(`${ids.length} marked complete.`); renderReceipts();
        } catch (e) { fail(e); }
      };
    });
  }

  // The details laid out to paste into QuickBooks
  function qbText(r) {
    const d = parseISO(r.purchase_date);
    return [
      `Vendor: ${r.vendor}`,
      `Date: ${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`,
      `Amount: ${signedMoney(r.amount)}`,
      `Paid with: ${paidText(r)}${r.paid_with === "account" && r.due_date ? ", due " + niceDate(r.due_date, { month: "short", day: "numeric", year: "numeric" }) : ""}`,
      ...(r.split_group && splitParts(r).length > 1
        ? [`Total: ${signedMoney(r.split_total)}, split between customers:`].concat(splitParts(r).map((p) => `  ${p.client_qb_name || p.client_name} (${rcTypeLabel(p.cost_type)}): ${signedMoney(p.amount)}${p.notes ? ` - ${p.notes}` : ""}`))
        : [`Customer: ${r.cost_type === "overhead" ? "Field/Office Supplies (no client)" : `${r.client_qb_name || r.client_name}${r.property && r.property !== r.client_name ? " · " + r.property : ""} (${rcTypeLabel(r.cost_type)})`}`]),
      r.ref_number ? `${r.kind === "bill" ? "Invoice" : "Receipt"} #: ${r.ref_number}` : "",
      r.reimbursable ? `Reimburse: ${r.person_name}` : "",
      `Memo: ${r.notes || ""} (sent in by ${r.person_name})`,
      r.invoice_note ? `For invoicing: ${r.invoice_note}` : "",
    ].filter(Boolean).join("\n");
  }
  // Every part of a split receipt that's loaded on the review page
  const splitParts = (r) => (r.split_group && state.rc && state.rc.all ? state.rc.all.all.filter((x) => x.split_group === r.split_group) : [r]);
  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || "Copied."); }
    catch (e) { modal(`<h2>Copy this</h2><textarea style="min-height:180px" readonly>${esc(text)}</textarea><div class="btn-row" style="justify-content:flex-end;margin-top:10px"><button data-close>Close</button></div>`, (m, close) => { $("textarea", m).select(); $("[data-close]", m).onclick = close; }); }
  }
  // A web page to work from in QuickBooks: each receipt's photo (drag it into QuickBooks, or save it)
  // beside the details, each with a Copy button. One file that opens in any browser, no sign-in needed.
  const toDataUrl = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  const attachName = (r, ext) => `${r.purchase_date} ${r.vendor} ${Math.abs(r.split_group ? r.split_total : r.amount).toFixed(2)}.${ext}`.replace(/[\\/:*?"<>|]/g, "-");
  async function downloadQbSheet(list, subtitle) {
    const seen = new Set();
    const items = list.slice().sort((a, b) => (a.purchase_date + (a.created_at || "")).localeCompare(b.purchase_date + (b.created_at || "")))
      .filter((r) => { if (!r.split_group) return true; if (seen.has(r.split_group)) return false; seen.add(r.split_group); return true; });
    if (items.length > 80 && !(await confirmBox("Big file?", `${items.length} receipts with photos makes a large file. Narrow the filters or tick fewer to keep it quick. Build it anyway?`, "Build it"))) return;
    let logo = "";
    try { logo = await toDataUrl(await (await fetch("assets/logo.png")).blob()); } catch (e) { /* no logo */ }
    const cards = [];
    for (const r of items) {
      let file = null;
      if (r.photo_path) {
        try {
          const url = await S.receiptFileUrl(r.photo_path);
          const blob = await (await fetch(url)).blob();
          const ext = (/\.([a-z0-9]+)$/i.exec(r.photo_path) || [])[1] || (r.photo_type === "application/pdf" ? "pdf" : "jpg");
          file = { data: await toDataUrl(blob), pdf: (r.photo_type || blob.type) === "application/pdf" || ext === "pdf", name: attachName(r, ext), type: r.photo_type || blob.type || "image/jpeg" };
        } catch (e) { file = { missing: true }; }
      }
      const lines = qbText(r.split_group ? { ...r, amount: r.split_total } : r).split("\n");
      const fields = [];
      lines.forEach((ln) => {
        const m = /^([^:]+): (.*)$/.exec(ln);
        if (m && !/^\s/.test(ln)) fields.push([m[1], m[2]]);
        else if (fields.length) fields[fields.length - 1][1] += "\n" + ln.trim();
      });
      const status = (RC_STATUS[r.status] || [r.status])[0];
      cards.push(`<section class="rc">
        <div class="pic">${!r.photo_path ? `<div class="none">No photo or file was sent in</div>`
          : file.missing ? `<div class="none">The photo couldn't be loaded</div>`
          : file.pdf ? `<object data="${file.data}" type="application/pdf"></object><a class="btn" download="${esc(file.name)}" href="${file.data}">Save PDF</a>`
          : `<img src="${file.data}" alt="${esc(r.vendor)}" draggable="true" data-name="${esc(file.name)}" data-type="${esc(file.type)}"><a class="btn" download="${esc(file.name)}" href="${file.data}">Save photo</a><p class="tip">Click the photo to see it larger. Drag it into QuickBooks, or save it and attach it.</p>`}</div>
        <div class="info"><p class="eyebrow">${esc(kindLabel(r))} · ${esc(status)} · sent in by ${esc(r.person_name || "")}</p>
          <h2>${esc(r.vendor)} · ${esc(signedMoney(r.split_group ? r.split_total : r.amount))}</h2>
          <table>${fields.map(([k, v]) => `<tr><th>${esc(k)}</th><td><span class="v">${esc(v)}</span></td><td><button type="button" class="copy" data-v="${esc(v)}">Copy</button></td></tr>`).join("")}</table>
          <button type="button" class="copy all" data-v="${esc(lines.join("\n"))}">Copy all</button>
          <a class="open" href="${esc(location.origin + location.pathname)}#receipt=${esc(r.id)}">Open in the app to mark complete</a></div>
      </section>`);
    }
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipts for QuickBooks ${esc(today())}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;600;700&display=swap">
<style>
body{font-family:Montserrat,Arial,sans-serif;color:#333;background:#f4f4f2;margin:0;padding:24px}
header{display:flex;gap:18px;align-items:center;margin-bottom:18px}header img{height:64px}
h1,h2{font-weight:300;text-transform:uppercase;letter-spacing:.04em;color:#5F351B;margin:0}h1{font-size:1.6rem}h2{font-size:1.1rem;margin:2px 0 10px}
.eyebrow{color:#F065A5;text-transform:uppercase;font-weight:700;font-size:.7rem;letter-spacing:.08em;margin:0}
.rc{display:grid;grid-template-columns:minmax(260px,42%) 1fr;gap:20px;background:#fff;border-radius:12px;padding:16px;margin-bottom:16px;border-top:4px solid #009344;break-inside:avoid}
.pic img{max-width:100%;max-height:560px;display:block;border:1px solid #ddd;border-radius:8px;cursor:grab}.pic object{width:100%;height:520px;border:1px solid #ddd;border-radius:8px}
.none{padding:40px 10px;text-align:center;color:#888;border:1px dashed #ccc;border-radius:8px}
.tip{font-size:.75rem;color:#777;margin:6px 0 0}
table{border-collapse:collapse;width:100%;font-size:.9rem}th{text-align:left;color:#5F351B;font-weight:600;padding:6px 8px 6px 0;vertical-align:top;white-space:nowrap}
td{padding:6px 4px;vertical-align:top;border-bottom:1px solid #eee}.v{white-space:pre-wrap}
button,.btn{font-family:inherit;font-size:.8rem;font-weight:600;border:1px solid #009344;background:#fff;color:#009344;border-radius:6px;padding:4px 10px;cursor:pointer;text-decoration:none;display:inline-block}
.btn{margin-top:8px;background:#009344;color:#fff}button.done{background:#8AC641;border-color:#8AC641;color:#fff}.all{margin-top:10px}
.open{display:block;margin-top:12px;font-size:.8rem;color:#5F351B}
#lb{position:fixed;inset:0;background:rgba(0,0,0,.85);display:none;align-items:center;justify-content:center;z-index:9;cursor:zoom-out}#lb.on{display:flex}#lb img{max-width:96vw;max-height:94vh;border-radius:6px;background:#fff}
.pic img{cursor:zoom-in}
@media (max-width:700px){.rc{grid-template-columns:1fr}}
@media print{body{background:#fff}.copy,.btn,.tip,.open{display:none}}
</style></head><body>
<header>${logo ? `<img src="${logo}" alt="Harmony Horticulture">` : ""}<div><p class="eyebrow">${esc(subtitle || "")} · ${items.length} ${items.length === 1 ? "receipt" : "receipts"}</p><h1>Receipts for QuickBooks</h1></div></header>
${cards.join("\n")}
<script>
document.addEventListener("click",function(e){var b=e.target.closest(".copy");if(!b)return;var t=b.getAttribute("data-v");
function ok(){var o=b.textContent;b.textContent="Copied";b.classList.add("done");setTimeout(function(){b.textContent=o;b.classList.remove("done")},1200)}
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,fb)}else fb();
function fb(){var a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();try{document.execCommand("copy");ok()}catch(x){}a.remove()}});
var lb=document.createElement("div");lb.id="lb";lb.innerHTML="<img alt=''>";document.body.appendChild(lb);
function shut(){lb.className=""}lb.onclick=shut;document.addEventListener("keydown",function(e){if(e.key==="Escape")shut()});
document.addEventListener("click",function(e){var i=e.target;if(i.tagName==="IMG"&&i.closest(".pic")){lb.querySelector("img").src=i.src;lb.className="on"}});
document.addEventListener("dragstart",function(e){var i=e.target;if(i.tagName!=="IMG"||!i.dataset.name)return;try{e.dataTransfer.setData("DownloadURL",i.dataset.type+":"+i.dataset.name+":"+i.src)}catch(x){}});
<\/script></body></html>`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    a.download = `Receipts for QuickBooks ${today()}.html`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async function downloadReceiptFile(r) {
    try {
      const url = await S.receiptFileUrl(r.photo_path);
      if (!url) return toast("The photo isn't available.", true);
      const blob = await (await fetch(url)).blob();
      const ext = (/\.([a-z0-9]+)$/i.exec(r.photo_path) || [])[1] || (r.photo_type === "application/pdf" ? "pdf" : "jpg");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${r.vendor} ${r.purchase_date} ${Math.abs(r.amount).toFixed(2)}.${ext}`.replace(/[\\/:*?"<>|]/g, "-");
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch (e) { fail(e); }
  }

  async function openReceiptFromLink(id, complete) {
    try {
      state.rc.tab = "queue";
      renderReceipts();
      const data = await loadReceiptData();
      const r = data.all.find((x) => x.id === id);
      if (!r) return toast("That receipt isn't in the app any more.", true);
      if (complete && r.status === "entered") { toast(`${r.vendor} ${signedMoney(r.amount)} is already marked complete.`); return receiptDetail(r); }
      if (complete && r.status === "duplicate") { toast("That one was set aside as a duplicate."); return receiptDetail(r); }
      if (complete) return markEnteredModal([r.id], 0, (data.dups.byId[r.id] || []).length, r);
      receiptDetail(r);
    } catch (e) { fail(e); }
  }

  async function receiptDetail(r) {
    if (!r) return;
    const data = state.rc.all || (await loadReceiptData());
    const flags = (data.dups.byId[r.id] || []);
    const ov = data.overlaps[r.id] || [];
    const client = clientById(r.client_id);
    if (!state.rc.cards) state.rc.cards = await S.receiptCards();
    const cards = state.rc.cards;
    const pk = paidKey({ ...r, otherCard: r.paid_with === "card" && !r.card_name }, cards);
    modal(`
      <div class="rc-detail${r.photo_path ? "" : " no-photo"}">
        <div class="rc-photo" id="rdPhoto">${r.photo_path ? '<p class="muted small">Loading photo…</p>' : '<p class="muted small">No photo or file was added.</p>'}</div>
        <div>
          <p class="eyebrow" style="margin-bottom:2px">${esc(kindLabel(r))} · sent in by ${esc(r.person_name)} · ${esc(new Date(r.created_at).toLocaleString())}</p>
          <h2 style="margin-bottom:8px">${esc(r.vendor)} · ${esc(signedMoney(r.amount))}</h2>
          ${r.split_group ? `<p class="small" style="margin:0 0 8px"><strong>Split receipt, total ${esc(signedMoney(r.split_total))}:</strong> ${splitParts(r).map((p) => `${esc(p.client_name)} ${esc(signedMoney(p.amount))} (${esc(rcTypeLabel(p.cost_type))})${p.notes ? `: ${esc(p.notes)}` : ""}`).join(" · ")}. Marking one part complete marks them all.</p>` : ""}
          <div>${rcStatusBadge(r)}${r.qb_entered_at ? ` <span class="small muted">on ${esc(niceDate(r.qb_entered_at))}${r.qb_entered_by ? " by " + esc(personName(r.qb_entered_by)) : ""}</span>` : ""}${r.billed_at ? ` <span class="badge approved">Billed ${esc(shortDate(r.billed_at))}</span>` : ""}${r.reimbursable ? ` <span class="badge ${r.reimbursed_at ? "approved" : "new"}">${r.reimbursed_at ? "Reimbursed " + esc(shortDate(r.reimbursed_at)) : "Reimbursable"}</span>` : ""}</div>
          <div class="btn-row" style="margin-top:10px"><button type="button" class="secondary small" data-copy>Copy for QuickBooks</button>${r.photo_path ? `<button type="button" class="secondary small" data-dl>Download ${r.photo_type === "application/pdf" ? "PDF" : "photo"}</button>` : ""}</div>
          ${flags.length ? `<div class="rc-flag"><strong>Possible duplicate</strong>${flags.map((m) => `
            <div class="rc-flag-row"><div>${esc(m.other.vendor)} ${esc(signedMoney(m.other.amount))} on ${esc(shortDate(m.other.purchase_date))}, ${esc(m.other.person_name)} · ${rcStatusBadge(m.other)}<div class="small muted">${esc(m.reason)}</div></div>
              <div class="btn-row"><button type="button" class="ghost small" data-other="${esc(m.other.id)}">Open it</button><button type="button" class="secondary small" data-clear="${esc(m.other.id)}">Not a duplicate</button>${r.status !== "entered" ? `<button type="button" class="danger small" data-dupof="${esc(m.other.id)}">Set this one aside</button>` : ""}</div></div>`).join("")}</div>` : ""}
          ${ov.length ? `<div class="rc-flag" style="border-left-color:var(--leaf);background:#F6FBEF"><strong>Materials also logged on time entries</strong><div class="small muted">Check these aren't the same purchase billed twice.</div>${ov.map((o) => `<div class="small" style="margin-top:4px">${esc(shortDate(o.date))}, ${esc(o.person)}: ${esc(o.materials)}</div>`).join("")}</div>` : ""}
          <div class="grid2" style="margin-top:12px">
            <div class="field"><label for="rdVendor">Vendor</label><input id="rdVendor" value="${esc(r.vendor)}"></div>
            <div class="field"><label for="rdAmount">Amount ($, minus for a credit)</label><input id="rdAmount" type="number" step="0.01" value="${esc(r.amount.toFixed(2))}"></div>
            <div class="field"><label for="rdDate">Date of purchase</label><input id="rdDate" type="date" value="${esc(r.purchase_date)}"></div>
            <div class="field"><label for="rdRef">${r.kind === "bill" ? "Invoice #" : "Receipt #"}</label><input id="rdRef" value="${esc(r.ref_number || "")}"></div>
            <div class="field"><label for="rdType">For</label><select id="rdType">${RC_ALL_TYPES.map(([v, l]) => `<option value="${v}" ${r.cost_type === v ? "selected" : ""}>${v === "overhead" ? l : "Client: " + l}</option>`).join("")}</select></div>
            <div class="field"><label for="rdClient">Client</label><input id="rdClient" list="rqClientList2" value="${esc(client ? client.name : "")}" placeholder="None for supplies"><datalist id="rqClientList2">${state.lists.clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div>
            <div class="field"><label for="rdPaid">Paid with</label><select id="rdPaid">${cards.map((c, i) => `<option value="card:${i}" ${pk === "card:" + i ? "selected" : ""}>${esc((c.name || "Company card") + (c.last4 ? " (" + c.last4 + ")" : ""))}</option>`).join("")}<option value="card:other" ${pk === "card:other" ? "selected" : ""}>Another company card</option><option value="personal" ${pk === "personal" ? "selected" : ""}>Paid personally</option><option value="account" ${pk === "account" ? "selected" : ""}>Invoice to pay</option></select></div>
            <div class="field"><label for="rdCard">Card last 4 (another card)</label><input id="rdCard" maxlength="4" inputmode="numeric" value="${esc(pk === "card:other" ? r.card_last4 || "" : "")}"></div>
            <div class="field"><label for="rdProperty">Property</label><input id="rdProperty" value="${esc(r.property || "")}"></div>
            ${r.kind === "bill" ? `<div class="field"><label for="rdDue">Due date</label><input id="rdDue" type="date" value="${esc(r.due_date || "")}"></div>` : "<div></div>"}
          </div>
          <div class="field"><label class="check"><input type="checkbox" id="rdReimb" ${r.reimbursable ? "checked" : ""}> Reimbursable (pay ${esc(r.person_name)} back)</label></div>
          <div class="field"><label for="rdNotes">Reason for the purchase</label><textarea id="rdNotes" maxlength="500">${esc(r.notes || "")}</textarea></div>
          <div class="field"><label for="rdInv">Note for invoicing</label><textarea id="rdInv" maxlength="500" rows="2" placeholder="Anything to check before this goes on an invoice">${esc(r.invoice_note || "")}</textarea></div>
          <div class="field"><label for="rdAdmin">Office note</label><input id="rdAdmin" value="${esc(r.admin_note || "")}" placeholder="Only admins see this"></div>
          <div class="btn-row">
            <button type="button" data-save class="secondary">Save changes</button>
            ${r.status === "to_review" ? `<button type="button" data-entered>Mark complete (in QuickBooks)</button>` : ""}
            ${r.status === "entered" ? `<button type="button" class="secondary" data-unenter>Undo "entered"</button>` : ""}
            ${r.status === "duplicate" ? `<button type="button" class="secondary" data-restore>Put back in the queue</button>` : ""}
            ${r.reimbursable && r.status !== "duplicate" ? (r.reimbursed_at ? `<button type="button" class="secondary" data-unreimb>Undo "reimbursed"</button>` : `<button type="button" class="secondary" data-reimb>Mark reimbursed</button>`) : ""}
            ${r.cost_type === "billable" && r.status !== "duplicate" ? (r.billed_at ? `<button type="button" class="secondary" data-unbill>Undo "billed"</button>` : `<button type="button" class="secondary" data-bill>Mark billed to client</button>`) : ""}
          </div>
          <div class="btn-row" style="margin-top:10px">
            <button type="button" class="ghost small" data-hist>History</button>
            <button type="button" class="danger small" data-del>Delete</button>
            <span style="flex:1"></span>
            <button type="button" class="secondary" data-close>Close</button>
          </div>
        </div>
      </div>`,
    (m, close) => {
      m.classList.add("wide");
      if (r.photo_path) S.receiptFileUrl(r.photo_path).then((url) => {
        const box = $("#rdPhoto", m); if (!box) return;
        if (!url) { box.innerHTML = '<p class="muted small">The photo isn\'t available (demo mode keeps only small photos).</p>'; return; }
        const pdf = r.photo_type === "application/pdf" || /\.pdf$/i.test(r.photo_path);
        box.innerHTML = pdf ? `<a class="btn secondary" href="${esc(url)}" target="_blank" rel="noopener">Open the PDF</a>` : `<a href="${esc(url)}" target="_blank" rel="noopener" title="Open full size"><img src="${esc(url)}" alt="Receipt"></a>`;
      }).catch((e) => { const box = $("#rdPhoto", m); if (box) box.textContent = S.friendlyError(e); });
      const after = (msg) => { close(); state.rc.all = null; toast(msg); renderReceipts(); };
      const update = async (patch, msg) => { try { await S.updateReceipts([r.id], patch); after(msg); } catch (e) { fail(e); } };
      $("[data-close]", m).onclick = close;
      $$("[data-other]", m).forEach((b) => (b.onclick = () => { close(); receiptDetail(data.all.find((x) => x.id === b.dataset.other)); }));
      $$("[data-clear]", m).forEach((b) => (b.onclick = () => update({ cleared_matches: Array.from(new Set((r.cleared_matches || []).concat(b.dataset.clear))) }, "Noted: not a duplicate.")));
      $$("[data-dupof]", m).forEach((b) => (b.onclick = () => update({ status: "duplicate", duplicate_of: b.dataset.dupof }, "Set aside as a duplicate. It won't be entered or billed.")));
      $("[data-save]", m).onclick = async () => {
        const v = $("#rdClient", m).value.trim().toLowerCase();
        const c = state.lists.clients.find((x) => x.name.toLowerCase() === v);
        const type = $("#rdType", m).value;
        if (type !== "overhead" && !c) return toast("Pick a client from the list, or choose Field/Office Supplies.", true);
        const pv = $("#rdPaid", m).value;
        const card = $("#rdCard", m).value.trim();
        if (pv === "card:other" && card && !/^\d{4}$/.test(card)) return toast("Card: use the last 4 digits.", true);
        const named = pv.startsWith("card:") && pv !== "card:other" ? cards[Number(pv.slice(5))] : null;
        if (!$("#rdNotes", m).value.trim()) return toast("Add the reason for the purchase.", true);
        try {
          await S.saveReceipt({
            id: r.id, kind: r.kind, vendor: $("#rdVendor", m).value, amount: Number($("#rdAmount", m).value), purchase_date: $("#rdDate", m).value,
            due_date: $("#rdDue", m) ? $("#rdDue", m).value || null : r.due_date, ref_number: $("#rdRef", m).value.trim() || null,
            cost_type: type, client_id: type === "overhead" ? null : c.id, paid_with: pv.startsWith("card:") ? "card" : pv,
            card_name: named ? named.name || null : null, card_last4: named ? named.last4 || null : pv === "card:other" ? card || null : null, reimbursable: $("#rdReimb", m).checked,
            property: $("#rdProperty", m).value.trim() || null, notes: $("#rdNotes", m).value.trim() || null, admin_note: $("#rdAdmin", m).value.trim() || null,
            invoice_note: $("#rdInv", m).value.trim() || null,
          }, true);
          after("Changes saved.");
        } catch (e) { fail(e); }
      };
      const ent = $("[data-entered]", m);
      if (ent) ent.onclick = () => { close(); markEnteredModal([r.id], 0, flags.length); };
      const un = $("[data-unenter]", m);
      if (un) un.onclick = async () => { if (await confirmBox("Undo entered?", "Puts this back in the review queue. Only do this if it isn't in QuickBooks, or you've taken it out.", "Undo")) update({ status: "to_review" }, "Back in the review queue."); };
      const rs = $("[data-restore]", m);
      if (rs) rs.onclick = () => update({ status: "to_review" }, "Back in the review queue.");
      const bl = $("[data-bill]", m);
      if (bl) bl.onclick = () => update({ billed_at: today() }, "Marked billed to the client.");
      const ub = $("[data-unbill]", m);
      if (ub) ub.onclick = () => update({ billed_at: null }, "Back on the unbilled list.");
      const rb = $("[data-reimb]", m);
      if (rb) rb.onclick = () => update({ reimbursed_at: today() }, `Marked as paid back to ${r.person_name}.`);
      const urb = $("[data-unreimb]", m);
      if (urb) urb.onclick = () => update({ reimbursed_at: null }, "Back on the reimbursable list.");
      $("[data-copy]", m).onclick = () => copyText(qbText(r), "Copied. Paste it into QuickBooks.");
      const dl = $("[data-dl]", m);
      if (dl) dl.onclick = () => downloadReceiptFile(r);
      $("[data-hist]", m).onclick = () => receiptHistoryModal(r);
      $("[data-del]", m).onclick = async () => {
        close();
        if (!(await confirmBox("Delete receipt?", `${r.vendor} ${signedMoney(r.amount)} on ${niceDate(r.purchase_date)}, and its photo. If it's a copy of another receipt, "Set this one aside" keeps a record instead. This can't be undone.`, "Delete"))) return;
        try { await S.deleteReceipt(r); state.rc.all = null; toast("Deleted."); renderReceipts(); } catch (e) { fail(e); }
      };
    });
  }

  async function receiptHistoryModal(r) {
    let rows = [];
    try { rows = await S.receiptHistory(r.id); } catch (e) { return fail(e); }
    const fields = { vendor: "Vendor", amount: "Amount", purchase_date: "Date", ref_number: "Number", cost_type: "Type", client_id: "Client", paid_with: "Paid with", card_name: "Card", card_last4: "Card last 4", reimbursable: "Reimbursable", reimbursed_at: "Reimbursed", status: "Status", qb_entered_at: "Entered in QuickBooks", billed_at: "Billed", notes: "What it was for", admin_note: "Office note" };
    const show = (k, v) => {
      if (v == null || v === "") return "—";
      if (k === "client_id") { const c = clientById(v); return c ? c.name : v; }
      if (k === "cost_type") return rcTypeLabel(v);
      if (k === "status") return (RC_STATUS[v] || [v])[0];
      if (k === "paid_with") return RC_PAID[v] || v;
      if (k === "reimbursable") return v ? "Yes" : "No";
      return v;
    };
    const html = rows.map((h) => {
      let detail = "";
      if (h.action === "update" && h.old_data && h.new_data) {
        detail = Object.keys(fields).filter((k) => String(h.old_data[k]) !== String(h.new_data[k]))
          .map((k) => `<div class="small">${fields[k]}: <s>${esc(show(k, h.old_data[k]))}</s> → ${esc(show(k, h.new_data[k]))}</div>`).join("") || `<div class="small muted">No visible change</div>`;
      }
      return `<div class="entry"><div><div class="title">${esc({ insert: "Sent in", update: "Changed", delete: "Deleted" }[h.action] || h.action)} by ${esc(personName(h.changed_by))}</div><div class="meta">${esc(new Date(h.changed_at).toLocaleString())}</div>${detail}</div></div>`;
    }).join("");
    modal(`<h2>Receipt history</h2><p class="small muted">${esc(r.vendor)} · ${esc(signedMoney(r.amount))} · ${esc(niceDate(r.purchase_date))}</p>${html || "<p class='muted'>No history yet.</p>"}<div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`,
      (m, close) => { $("[data-close]", m).onclick = close; });
  }

  // ---------- admin: reports ----------
  function renderReceiptReports(body) {
    const lm = lastMonth();
    const rr = state.rc.reports || (state.rc.reports = { month: lm.from.slice(0, 7), from: "", to: today() });
    const people = (state.profiles || []).map((p) => ({ id: p.id, name: p.full_name || p.email }));
    body.innerHTML = `
      <div class="card">
        <h2>All receipts (edit and upload)</h2>
        <p class="small muted">Every receipt and invoice in the dates you pick, for everyone or one person, as an Excel sheet. Fix things in the sheet if that's easier, then tap <strong>Upload changes</strong> and choose the file. You'll see every change before it's saved.</p>
        <div class="grid4">
          <div class="field"><label for="raFrom">From</label><input type="date" id="raFrom" value="${esc(rr.raFrom || today().slice(0, 4) + "-01-01")}"></div>
          <div class="field"><label for="raTo">To</label><input type="date" id="raTo" value="${esc(rr.raTo || today())}"></div>
          <div class="field"><label for="raWho">Person</label><select id="raWho"><option value="">Everyone</option>${people.map((p) => `<option value="${esc(p.id)}" ${rr.raWho === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
        </div>
        <div class="btn-row"><button type="button" id="raGo">Download</button><button type="button" class="secondary" id="raUp">Upload changes</button></div>
      </div>
      <div class="card">
        <h2>Unbilled client costs</h2>
        <p class="small muted">Billable receipts and invoices not marked as billed yet, by client: one summary tab and one tab per client. Receipts set aside as duplicates are left out.</p>
        <div class="grid4">
          <div class="field"><label for="ruFrom">From</label><input type="date" id="ruFrom" value="${esc(rr.from)}"></div>
          <div class="field"><label for="ruTo">To</label><input type="date" id="ruTo" value="${esc(rr.to)}"></div>
        </div>
        <button type="button" id="ruGo">Download</button>
      </div>
      <div class="card">
        <h2>Reimbursable</h2>
        <p class="small muted">Receipts marked reimbursable, by the person to pay back: a summary tab and one tab per person. Use the review queue's "Reimbursable, not paid back" filter and Mark reimbursed once you've paid them.</p>
        <div class="grid4">
          <div class="field"><label for="rbFrom">From</label><input type="date" id="rbFrom" value="${esc(rr.rbFrom || monthStart())}"></div>
          <div class="field"><label for="rbTo">To</label><input type="date" id="rbTo" value="${esc(rr.rbTo || today())}"></div>
          <div class="field"><label for="rbWhich">Show</label><select id="rbWhich"><option value="open" ${rr.rbWhich !== "all" ? "selected" : ""}>Not paid back yet</option><option value="all" ${rr.rbWhich === "all" ? "selected" : ""}>All, including paid back</option></select></div>
        </div>
        <button type="button" id="rbGo">Download</button>
      </div>
      <div class="card">
        <h2>Likely duplicates</h2>
        <p class="small muted">Every pair of receipts that looks like the same purchase, side by side, strongest first: same photo, same vendor and number, or same vendor and amount within 3 days. Pairs you've marked "Not a duplicate" are left out. A second tab lists receipts where materials were also logged on a time entry.</p>
        <button type="button" id="rdGo">Download</button>
      </div>
      <div class="card">
        <h2>Monthly list by card</h2>
        <p class="small muted">Everything sent in for one month, with a tab for each card (to check against the card statement), one for things paid personally, and one for invoices to pay.</p>
        <div class="grid4"><div class="field"><label for="rmMonth">Month</label><input type="month" id="rmMonth" value="${esc(rr.month)}"></div></div>
        <button type="button" id="rmGo">Download</button>
      </div>`;
    $("#raFrom").onchange = (e) => { rr.raFrom = e.target.value; };
    $("#raTo").onchange = (e) => { rr.raTo = e.target.value; };
    $("#raWho").onchange = (e) => { rr.raWho = e.target.value; };
    $("#raGo").onclick = async () => {
      try {
        const { all } = await data();
        const from = $("#raFrom").value, to = $("#raTo").value, who = $("#raWho").value;
        const rows = all.filter((r) => (!from || r.purchase_date >= from) && (!to || r.purchase_date <= to) && (!who || r.user_id === who));
        if (!rows.length) return toast("No receipts match.");
        const person = who ? (people.find((p) => p.id === who) || {}).name : "";
        await Exports.exportReceiptSheet(rows, { title: person ? `Receipts: ${person}` : "All receipts", subtitle: `${from ? niceDate(from) : "Start"} to ${to ? niceDate(to) : "today"} · edit the white columns, then upload this file in the app`, filename: `Harmony Horticulture Receipts ${person ? person + " " : ""}${from || "start"} to ${to || today()}.xlsx` });
      } catch (e) { fail(e); }
    };
    $("#raUp").onclick = () => receiptUploadModal(async () => (await loadReceiptData()).all, () => { state.rc.all = null; });
    $("#rbFrom").onchange = (e) => { rr.rbFrom = e.target.value; };
    $("#rbTo").onchange = (e) => { rr.rbTo = e.target.value; };
    $("#rbWhich").onchange = (e) => { rr.rbWhich = e.target.value; };
    $("#ruFrom").onchange = (e) => { rr.from = e.target.value; };
    $("#ruTo").onchange = (e) => { rr.to = e.target.value; };
    $("#rmMonth").onchange = (e) => { rr.month = e.target.value; };
    const data = async () => state.rc.all || (await loadReceiptData());
    $("#ruGo").onclick = async () => {
      try {
        const { all } = await data();
        const rows = all.filter((r) => r.cost_type === "billable" && !r.billed_at && r.status !== "duplicate" && (!rr.from || r.purchase_date >= rr.from) && (!rr.to || r.purchase_date <= rr.to));
        if (!rows.length) return toast("Nothing billable is waiting to be billed in these dates.");
        await Exports.exportUnbilledCosts(rows, { from: rr.from, to: rr.to });
      } catch (e) { fail(e); }
    };
    $("#rbGo").onclick = async () => {
      try {
        const { all } = await data();
        const from = $("#rbFrom").value, to = $("#rbTo").value, open = $("#rbWhich").value !== "all";
        const rows = all.filter((r) => r.reimbursable && r.status !== "duplicate" && (!open || !r.reimbursed_at) && (!from || r.purchase_date >= from) && (!to || r.purchase_date <= to));
        if (!rows.length) return toast(open ? "Nothing waiting to be paid back in these dates." : "No reimbursable receipts in these dates.");
        await Exports.exportReimbursable(rows, { from, to, open });
      } catch (e) { fail(e); }
    };
    $("#rdGo").onclick = async () => {
      try {
        const { all, dups, overlaps } = await data();
        await Exports.exportReceiptDuplicates(dups.pairs, all.filter((r) => overlaps[r.id]).map((r) => ({ r, hits: overlaps[r.id] })));
      } catch (e) { fail(e); }
    };
    $("#rmGo").onclick = async () => {
      if (!rr.month) return toast("Pick a month.");
      try {
        const { all } = await data();
        const [y, mo] = rr.month.split("-").map(Number);
        const from = `${rr.month}-01`, to = isoDate(new Date(y, mo, 0));
        const rows = all.filter((r) => r.purchase_date >= from && r.purchase_date <= to);
        if (!rows.length) return toast("Nothing was sent in for that month.");
        await Exports.exportReceiptsByCard(rows, { from, to, month: niceDate(from, { month: "long", year: "numeric" }) });
      } catch (e) { fail(e); }
    };
  }

  // ---------- admin: emails and cards ----------
  async function renderReceiptSettings(body) {
    body.innerHTML = `<div class="card"><p class="muted">Loading…</p></div>`;
    let s;
    try { s = await S.receiptSettings(); } catch (e) { body.innerHTML = `<div class="card">${esc(S.friendlyError(e))}</div>`; return; }
    const cards = (s.cards || []).map((c) => ({ ...c }));
    const draw = () => {
      body.innerHTML = `
      <div class="card">
        <h2>Emails</h2>
        <div class="field"><label for="rsTo">Send to (one email address per line)</label><textarea id="rsTo" rows="3" placeholder="name@harmonyhorticulture.com">${esc((s.notify_to || []).join("\n"))}</textarea></div>
        <div class="field"><label class="check"><input type="checkbox" id="rsDigest" ${s.digest_on !== false ? "checked" : ""}> <span><strong>Morning summary</strong> at 7 AM of every receipt and invoice sent in the day before, with the photos and PDFs attached, the details ready to copy into QuickBooks, and a Mark complete button for each. No email on days when nothing came in.</span></label></div>
        <div class="field"><label class="check"><input type="checkbox" id="rsEach" ${s.notify_each ? "checked" : ""}> <span><strong>An email for every receipt</strong> as soon as it's sent in, with the photo attached. Leave this off to get only the morning summary.</span></label></div>
        <p class="small muted">Replying to an email goes to the person who sent the receipt in.${S.mode === "demo" ? " Demo mode doesn't send email." : ""}</p>
      </div>
      <div class="card">
        <h2>Company cards</h2>
        <p class="small muted">People pick from these under "Paid with" when they send in a receipt. They can also choose Another company card, I paid for this - need reimbursement (marked reimbursable), or (for invoices) Not paid yet.</p>
        ${cards.map((c, i) => `<div class="grid4" style="align-items:end"><div class="field" style="grid-column:span 2"><label for="rsCn${i}">Card name</label><input id="rsCn${i}" data-cn="${i}" value="${esc(c.name || "")}" placeholder="Stephanie's card"></div><div class="field"><label for="rsCl${i}">Last 4 digits</label><input id="rsCl${i}" data-cl="${i}" maxlength="4" inputmode="numeric" value="${esc(c.last4 || "")}"></div><div class="field"><button type="button" class="ghost small" data-cx="${i}">Remove</button></div></div>`).join("")}
        <button type="button" class="secondary small" id="rsAddCard">+ Add a card</button>
      </div>
      <button type="button" id="rsSave">Save settings</button>`;
      const readCards = () => cards.forEach((c, i) => { c.name = $(`[data-cn="${i}"]`).value.trim(); c.last4 = $(`[data-cl="${i}"]`).value.trim(); });
      const readAll = () => { readCards(); s.notify_to = $("#rsTo").value.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean); s.digest_on = $("#rsDigest").checked; s.notify_each = $("#rsEach").checked; };
      $("#rsAddCard").onclick = () => { readAll(); cards.push({ name: "", last4: "" }); draw(); };
      $$("[data-cx]").forEach((b) => (b.onclick = () => { readAll(); cards.splice(Number(b.dataset.cx), 1); draw(); }));
      $("#rsSave").onclick = async () => {
        readAll();
        const bad = s.notify_to.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
        if (bad.length) return toast(`Check ${bad.join(", ")}: that doesn't look like an email address.`, true);
        const list = cards.filter((c) => c.name || c.last4);
        if (list.some((c) => c.last4 && !/^\d{4}$/.test(c.last4))) return toast("Card numbers: use just the last 4 digits.", true);
        if (list.some((c) => !c.name)) return toast("Give each card a name, like Stephanie's card.", true);
        try {
          await S.saveReceiptSettings({ notify_to: Array.from(new Set(s.notify_to)), digest_on: s.digest_on, notify_each: s.notify_each, cards: list });
          state.rc.cards = null; toast("Saved.");
        } catch (e) { fail(e); }
      };
    };
    draw();
  }

  // =====================================================================
  // Start
  // =====================================================================
  $("#signOutBtn").onclick = () => S.signOut();
  $("#signOutBtnMobile").onclick = () => S.signOut();
  $("#resetDemoBtn").onclick = async () => {
    if (!(await confirmBox("Reset demo data?", "This clears everything you've tried in demo mode and starts fresh.", "Reset"))) return;
    await S.resetDemo(); state.form = null; state.rc = null; startApp();
  };

  S.onAuthChange((event) => {
    if (event === "SIGNED_OUT") { state.me = null; state.view = "log"; state.form = null; state.review = null; state.rc = null; renderSignIn(); }
    else if (event === "SIGNED_IN" || event === "PASSWORD_RECOVERY" || event === "USER_UPDATED") {
      if (event === "USER_UPDATED" && state.me && !state.me.needs_password) return;
      if (event === "SIGNED_IN" && state.me && !$("#appView").classList.contains("hidden")) return; // token refresh on tab focus
      startApp();
    }
  });
  startApp();
})();
