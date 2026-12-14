// =====================================================================
// Branded Excel downloads (Montserrat, brand colors, official logo)
// =====================================================================
(function () {
  const BROWN = "FF5F351B";
  const PINK = "FFF065A5";
  const GREEN = "FF009344";
  const LEAF = "FF8AC641";
  const PANEL = "FFF2F2F2";
  const TEXT = "FF1A1A1A";
  const GRAY = "FF595959";
  const FONT = "Montserrat";

  let logoCache = null;
  async function logoBase64() {
    if (logoCache) return logoCache;
    const res = await fetch("assets/logo.png");
    const buf = await res.arrayBuffer();
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    logoCache = btoa(bin);
    return logoCache;
  }

  function safeSheetName(name, used) {
    let base = String(name || "Sheet").replace(/[\[\]:*?\/\\]/g, " ").trim().slice(0, 31) || "Sheet";
    let n = base;
    let i = 2;
    while (used.has(n.toLowerCase())) {
      const suffix = ` (${i++})`;
      n = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(n.toLowerCase());
    return n;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function materialsText(e) {
    return e.materials.map((m) => `${m.name} x ${m.quantity}${m.unit && m.unit !== "each" ? " " + m.unit : ""}${m.is_new ? " (new)" : ""}`).join("; ");
  }

  // Adds a branded sheet: logo, caps title, pink subtitle, brown header row, gray body
  async function brandedSheet(wb, used, opts) {
    const ws = wb.addWorksheet(safeSheetName(opts.name, used), {
      views: [{ state: "frozen", ySplit: 6, showGridLines: false }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
      headerFooter: { oddFooter: '&L&"Montserrat"&8Harmony Horticulture&R&"Montserrat"&8Page &P of &N' },
    });
    ws.columns = opts.columns.map((c) => ({ key: c.key, width: c.width || 14 }));

    const img = wb.addImage({ base64: await logoBase64(), extension: "png" });
    ws.addImage(img, { tl: { col: 0.15, row: 0.15 }, ext: { width: 131, height: 96 } });
    for (let r = 1; r <= 5; r++) ws.getRow(r).height = r === 5 ? 12 : 21;

    const titleCol = opts.columns.length > 2 ? 3 : 2;
    const t = ws.getCell(2, titleCol);
    t.value = String(opts.title).toUpperCase();
    t.font = { name: FONT, size: 16, color: { argb: BROWN } };
    const s = ws.getCell(3, titleCol);
    s.value = String(opts.subtitle || "").toUpperCase();
    s.font = { name: FONT, size: 9, bold: true, color: { argb: PINK } };
    const g = ws.getCell(4, titleCol);
    g.value = `Prepared ${new Date().toLocaleDateString()}`;
    g.font = { name: FONT, size: 8, color: { argb: GRAY } };

    const header = ws.getRow(6);
    opts.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.header;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BROWN } };
      cell.alignment = { vertical: "middle", horizontal: c.align || "left", wrapText: true };
    });
    header.height = 22;

    let rowNum = 7;
    opts.rows.forEach((r, idx) => {
      const row = ws.getRow(rowNum++);
      opts.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.value = r[c.key] === undefined ? null : r[c.key];
        cell.font = { name: FONT, size: 10, color: { argb: TEXT } };
        if (idx % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PANEL } };
        cell.alignment = { vertical: "top", horizontal: c.align || "left", wrapText: !!c.wrap };
        if (c.numFmt) cell.numFmt = c.numFmt;
      });
    });
    if (!opts.rows.length) {
      const cell = ws.getRow(rowNum++).getCell(1);
      cell.value = opts.emptyText || "No time in this range.";
      cell.font = { name: FONT, size: 10, italic: true, color: { argb: GRAY } };
    }

    if (opts.totals) {
      const row = ws.getRow(rowNum++);
      opts.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.value = opts.totals[c.key] === undefined ? null : opts.totals[c.key];
        cell.font = { name: FONT, size: 10, bold: true, color: { argb: BROWN } };
        cell.border = { top: { style: "medium", color: { argb: GREEN } } };
        cell.alignment = { horizontal: c.align || "left" };
        if (c.numFmt) cell.numFmt = c.numFmt;
      });
    }
    return ws;
  }

  async function download(wb, filename) {
    wb.creator = "Harmony Horticulture";
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename.replace(/[\\/:*?"<>|]/g, "-");
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  const HOURS = "0.00";
  const MONEY = '"$"#,##0.00';
  const DATE = "mm/dd/yyyy";
  const sumHours = (list) => list.reduce((s, e) => s + e.hours, 0);
  const rangeText = (from, to) => (from || to ? `${from ? fmtDate(from).toLocaleDateString() : "start"} to ${to ? fmtDate(to).toLocaleDateString() : "today"}` : "All dates");

  const entryColumns = (withPerson) => [
    { header: "Date", key: "date", width: 12, numFmt: DATE },
    ...(withPerson ? [{ header: "Person", key: "person", width: 20 }] : []),
    { header: "Client", key: "client", width: 30, wrap: true },
    { header: "Property", key: "property", width: 22, wrap: true },
    { header: "Service", key: "service", width: 20, wrap: true },
    { header: "Hours", key: "hours", width: 9, numFmt: HOURS, align: "right" },
    { header: "Description", key: "description", width: 44, wrap: true },
    { header: "Materials", key: "materials", width: 32, wrap: true },
    { header: "Site min", key: "sitemin", width: 10, numFmt: MONEY, align: "right" },
    { header: "QuickBooks", key: "status", width: 14 },
  ];
  const entryRow = (e) => ({
    date: fmtDate(e.entry_date),
    person: e.person_name,
    client: e.client_name + (e.client_one_off ? " (one-off)" : ""),
    property: e.property,
    service: e.service_name,
    hours: e.hours,
    description: e.description,
    materials: materialsText(e),
    sitemin: e.site_minimum_amount || null,
    status: e.qb_exported_at ? "In QuickBooks" : "",
  });
  const byDateAsc = (a, b) => (a.entry_date + (a.created_at || "")).localeCompare(b.entry_date + (b.created_at || ""));

  // TT-18 / TT-11: a list of entries (filtered list, or my own time)
  async function exportEntries(entries, { title, subtitle, filename, withPerson, dailyTotals }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const list = entries.slice().sort(byDateAsc);
    await brandedSheet(wb, used, {
      name: "Time", title, subtitle, columns: entryColumns(withPerson),
      rows: list.map(entryRow), totals: { date: "Total", hours: sumHours(list) },
    });
    if (dailyTotals) {
      const days = {};
      list.forEach((e) => { days[e.entry_date] = (days[e.entry_date] || 0) + e.hours; });
      await brandedSheet(wb, used, {
        name: "Daily totals", title: "Daily totals", subtitle,
        columns: [{ header: "Date", key: "date", width: 14, numFmt: DATE }, { header: "Hours", key: "hours", width: 10, numFmt: HOURS, align: "right" }],
        rows: Object.keys(days).sort().map((d) => ({ date: fmtDate(d), hours: days[d] })),
        totals: { date: "Total", hours: sumHours(list) },
      });
    }
    await download(wb, filename);
  }

  // Month tabs follow the Log time form, field for field
  const formColumns = [
    { header: "Client", key: "client", width: 28, wrap: true },
    { header: "Property", key: "property", width: 20, wrap: true },
    { header: "Date", key: "date", width: 12, numFmt: DATE },
    { header: "Hours", key: "hours", width: 8, numFmt: HOURS, align: "right" },
    { header: "Service", key: "service", width: 22, wrap: true },
    { header: "Description", key: "description", width: 44, wrap: true },
    { header: "Site minimum ($)", key: "sitemin", width: 11, numFmt: MONEY, align: "right" },
    { header: "Origination", key: "orig", width: 11 },
    { header: "Materials", key: "materials", width: 30, wrap: true },
    { header: "QuickBooks", key: "status", width: 13 },
  ];
  const formRow = (e) => ({ ...entryRow(e), orig: e.origination ? "Yes" : "" });

  // Yearly time card: one workbook per person per year, a Summary tab and a tab per month
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  async function exportYear(entries, { person, year, clock }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const list = entries.slice().sort(byDateAsc);
    const byMonth = MONTHS.map((_, i) => list.filter((e) => Number(e.entry_date.slice(5, 7)) === i + 1));
    const now = new Date();
    const lastMonth = Number(year) < now.getFullYear() ? 12 : Number(year) > now.getFullYear() ? 0 : now.getMonth() + 1;
    await brandedSheet(wb, used, {
      name: "Summary", title: `${person} ${year} time card`, subtitle: `Hours by month, January to December ${year}`,
      columns: [
        { header: "Month", key: "month", width: 18 },
        { header: "Entries", key: "count", width: 10, align: "right" },
        { header: "Hours", key: "hours", width: 10, numFmt: HOURS, align: "right" },
        { header: "Not yet in QuickBooks", key: "open", width: 14, numFmt: HOURS, align: "right" },
      ],
      rows: MONTHS.map((m, i) => ({ month: `${m} ${year}`, count: byMonth[i].length, hours: sumHours(byMonth[i]), open: sumHours(byMonth[i].filter((e) => !e.qb_exported_at)) })),
      totals: { month: "Total", count: list.length, hours: sumHours(list), open: sumHours(list.filter((e) => !e.qb_exported_at)) },
    });
    for (let i = 0; i < 12; i++) {
      if (i + 1 > lastMonth && !byMonth[i].length) continue; // months that haven't happened yet
      await brandedSheet(wb, used, {
        name: `${MONTHS[i]} ${year}`, title: `${MONTHS[i]} ${year}`, subtitle: person,
        columns: formColumns, rows: byMonth[i].map(formRow),
        totals: { client: "Total", hours: sumHours(byMonth[i]) }, emptyText: "No time logged this month.",
      });
    }
    if (clock && clock.length) {
      const fmtT = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
      const rows = clock.slice().sort((a, b) => a.clock_in.localeCompare(b.clock_in)).map((c) => {
        const d = new Date(c.clock_in);
        const hrs = c.clock_out ? (new Date(c.clock_out) - d) / 3600000 : null;
        return { date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), in: fmtT(c.clock_in), out: c.clock_out ? fmtT(c.clock_out) : "Still clocked in", hours: hrs, note: c.note || "" };
      });
      await brandedSheet(wb, used, {
        name: "Clock punches", title: "Clock punches", subtitle: `${person} · ${year}`,
        columns: [
          { header: "Date", key: "date", width: 12, numFmt: DATE },
          { header: "Clock in", key: "in", width: 12 },
          { header: "Clock out", key: "out", width: 16 },
          { header: "Hours", key: "hours", width: 10, numFmt: HOURS, align: "right" },
          { header: "Note", key: "note", width: 40, wrap: true },
        ],
        rows, totals: { date: "Total", hours: rows.reduce((t, r) => t + (r.hours || 0), 0) },
      });
    }
    await download(wb, `${person} Time Card ${year}.xlsx`);
  }

  // TT-19: summary tab + one tab per person; people with no time show 0
  async function exportTimeByPerson(entries, people, { from, to }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set(["summary"]);
    const sub = rangeText(from, to);
    const byPerson = people.map((p) => ({ p, list: entries.filter((e) => e.user_id === p.id).sort(byDateAsc) }));
    await brandedSheet(wb, new Set(), {
      name: "Summary", title: "Time by person", subtitle: sub,
      columns: [
        { header: "Person", key: "person", width: 26 },
        { header: "Total hours", key: "hours", width: 13, numFmt: HOURS, align: "right" },
        { header: "Billable hours", key: "billable", width: 15, numFmt: HOURS, align: "right" },
        { header: "Entries", key: "count", width: 10, align: "right" },
      ],
      rows: byPerson.map(({ p, list }) => ({
        person: p.full_name || p.email,
        hours: sumHours(list),
        billable: sumHours(list.filter((e) => e.service_billable)),
        count: list.length,
      })),
      totals: {
        person: "Total", hours: sumHours(entries), billable: sumHours(entries.filter((e) => e.service_billable)),
        count: entries.length,
      },
    });
    for (const { p, list } of byPerson) {
      await brandedSheet(wb, used, {
        name: p.full_name || p.email, title: p.full_name || p.email, subtitle: sub,
        columns: entryColumns(false), rows: list.map(entryRow), totals: { date: "Total", hours: sumHours(list) },
      });
    }
    await download(wb, `Harmony Horticulture Time by Person ${from || ""} to ${to || ""}.xlsx`);
  }

  // TT-22: branded time and materials backup for one client
  async function exportClientSummary(entries, clientName, { from, to }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const list = entries.slice().sort(byDateAsc);
    const sub = `${clientName} · ${rangeText(from, to)}`;
    await brandedSheet(wb, used, {
      name: "Time", title: "Time and materials summary", subtitle: sub,
      columns: [
        { header: "Date", key: "date", width: 12, numFmt: DATE },
        { header: "Consultant", key: "person", width: 20 },
        { header: "Property", key: "property", width: 22, wrap: true },
        { header: "Service", key: "service", width: 22, wrap: true },
        { header: "Description", key: "description", width: 48, wrap: true },
        { header: "Hours", key: "hours", width: 9, numFmt: HOURS, align: "right" },
      ],
      rows: list.map(entryRow), totals: { date: "Total hours", hours: sumHours(list) },
    });
    const mats = [];
    list.forEach((e) => e.materials.forEach((m) => mats.push({
      date: fmtDate(e.entry_date), person: e.person_name, material: m.name, qty: m.quantity, unit: m.unit,
      price: m.unit_price, total: m.unit_price == null ? null : m.unit_price * m.quantity,
    })));
    const matTotal = mats.reduce((s, m) => s + (m.total || 0), 0);
    await brandedSheet(wb, used, {
      name: "Materials", title: "Materials", subtitle: sub, emptyText: "No materials in this range.",
      columns: [
        { header: "Date", key: "date", width: 12, numFmt: DATE },
        { header: "Consultant", key: "person", width: 20 },
        { header: "Material", key: "material", width: 40, wrap: true },
        { header: "Qty", key: "qty", width: 8, numFmt: "0.00", align: "right" },
        { header: "Unit", key: "unit", width: 10 },
        { header: "Unit price", key: "price", width: 12, numFmt: MONEY, align: "right" },
        { header: "Total", key: "total", width: 12, numFmt: MONEY, align: "right" },
      ],
      rows: mats, totals: mats.some((m) => m.total != null) ? { date: "Total", total: matTotal } : null,
    });
    await download(wb, `${clientName} - Time and Materials - ${from || ""} to ${to || ""}.xlsx`);
  }

  // Every client in the range: a summary tab, then one tab per client with its time and materials
  async function exportAllClientSummaries(entries, { from, to }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set(["summary"]);
    const sub = rangeText(from, to);
    const byClient = new Map();
    entries.slice().sort(byDateAsc).forEach((e) => {
      const k = e.client_name;
      if (!byClient.has(k)) byClient.set(k, []);
      byClient.get(k).push(e);
    });
    const names = Array.from(byClient.keys()).sort((a, b) => a.localeCompare(b));
    const matTotal = (list) => list.reduce((s, e) => s + e.materials.reduce((t, m) => t + (m.unit_price == null ? 0 : m.unit_price * m.quantity), 0), 0);
    const siteMin = (list) => list.reduce((s, e) => s + (e.site_minimum_amount || 0), 0);
    await brandedSheet(wb, new Set(), {
      name: "Summary", title: "Client summary", subtitle: sub,
      columns: [
        { header: "Client", key: "client", width: 40, wrap: true },
        { header: "Type", key: "type", width: 12 },
        { header: "Entries", key: "count", width: 10, align: "right" },
        { header: "Hours", key: "hours", width: 10, numFmt: HOURS, align: "right" },
        { header: "Materials", key: "mats", width: 13, numFmt: MONEY, align: "right" },
        { header: "Site minimums", key: "min", width: 15, numFmt: MONEY, align: "right" },
      ],
      rows: names.map((n) => { const l = byClient.get(n); return { client: n, type: l[0].client_one_off ? "One-off" : "Recurring", count: l.length, hours: sumHours(l), mats: matTotal(l), min: siteMin(l) }; }),
      totals: { client: "Total", count: entries.length, hours: sumHours(entries), mats: matTotal(entries), min: siteMin(entries) },
    });
    for (const n of names) {
      const list = byClient.get(n);
      await brandedSheet(wb, used, {
        name: n, title: n, subtitle: sub,
        columns: [
          { header: "Date", key: "date", width: 12, numFmt: DATE },
          { header: "Consultant", key: "person", width: 20 },
          { header: "Service", key: "service", width: 26, wrap: true },
          { header: "Description", key: "description", width: 44, wrap: true },
          { header: "Hours", key: "hours", width: 9, numFmt: HOURS, align: "right" },
          { header: "Materials", key: "materials", width: 32, wrap: true },
          { header: "Site min", key: "sitemin", width: 10, numFmt: MONEY, align: "right" },
        ],
        rows: list.map(entryRow), totals: { date: "Total", hours: sumHours(list) },
      });
    }
    await download(wb, `Harmony Horticulture Client Summary ${from || ""} to ${to || ""}.xlsx`);
  }

  // TT-21: QuickBooks file in the same layout as the October 2026 bill
  function qbItem(e) {
    const name = e.person_qb_name || "";
    return (e.service_qb_item || "").replace(/\{consultant\}/g, name).replace(/\s+/g, " ").trim();
  }
  function quickBooksCheck(entries) {
    const ready = [];
    const held = [];
    entries.forEach((e) => {
      if (!e.service_billable) return; // non-billable time never goes to QuickBooks
      const reasons = [];
      if (!e.service_type_id) reasons.push("No service type");
      if (/\{consultant\}/.test(e.service_qb_item || "") && !e.person_qb_name) reasons.push(`No QuickBooks name for ${e.person_name}`);
      (reasons.length ? held : ready).push({ e, reasons });
    });
    return { ready: ready.map((r) => r.e), held };
  }
  const RC_PAID_SHORT = { card: "company card", personal: "paid personally", account: "invoice" };
  const receiptText = (r) => `${r.vendor} $${Number(r.amount).toFixed(2)} on ${fmtDate(r.purchase_date).toLocaleDateString()}, ${r.paid_with === "card" ? r.card_name || "company card" : RC_PAID_SHORT[r.paid_with] || r.paid_with || ""}`;
  async function exportQuickBooks(entries, { from, to, receipts }) {
    const { ready, held } = quickBooksCheck(entries);
    const list = ready.slice().sort((a, b) => (a.client_qb_name || a.client_name).localeCompare(b.client_qb_name || b.client_name) || byDateAsc(a, b));
    const wb = new ExcelJS.Workbook();
    const used = new Set(["quickbooks bill"]);
    // Plain sheet, same 4 columns as "Robbie Stephens October 2026 Bill - QuickBooks.xlsx"
    const ws = wb.addWorksheet("QuickBooks Bill");
    ws.columns = [
      { header: "Product/Service", key: "item", width: 70 },
      { header: "Description", key: "description", width: 50 },
      { header: "Qty", key: "qty", width: 8 },
      { header: "Customer", key: "customer", width: 30 },
      // Who and Reimbursable sit to the right of the QuickBooks columns, so the import can skip them
      { header: "Person", key: "person", width: 20 },
      { header: "Reimbursable", key: "reimb", width: 28 },
    ];
    ws.getRow(1).font = { bold: true };
    const reimb = (window.ReceiptMatch && window.ReceiptMatch.materialReimbursable(list, receipts || [])) || {};
    const matInfo = (e, m, i) => reimb[m.id != null ? m.id : e.id + ":" + i] || { receipts: [], reimbursable: "" };
    list.forEach((e) => ws.addRow({ item: qbItem(e), description: e.description, qty: e.hours, customer: e.client_qb_name || e.client_name, person: e.person_name }));
    list.forEach((e) => e.materials.forEach((m, i) => ws.addRow({ item: m.name, description: `Materials · ${e.entry_date}`, qty: m.quantity, customer: e.client_qb_name || e.client_name, person: e.person_name, reimb: matInfo(e, m, i).reimbursable })));

    await brandedSheet(wb, used, {
      name: "Details", title: "QuickBooks export details", subtitle: rangeText(from, to),
      columns: entryColumns(true), rows: list.map(entryRow), totals: { date: "Total", hours: sumHours(list) },
    });
    const mats = [];
    list.forEach((e) => e.materials.forEach((m, i) => {
      const info = matInfo(e, m, i);
      mats.push({
        date: fmtDate(e.entry_date), person: e.person_name, client: e.client_qb_name || e.client_name, material: m.name,
        qty: m.quantity, unit: m.unit || "", price: m.unit_price, amount: m.unit_price == null ? null : Math.round(m.unit_price * m.quantity * 100) / 100,
        from: !m.is_new && m.material_id ? "Price list (stock)" : "New, bought for this job",
        receipt: info.receipts.map(receiptText).join("; "), reimb: info.reimbursable,
      });
    }));
    await brandedSheet(wb, used, {
      name: "Materials", title: "Materials: who used what", subtitle: rangeText(from, to),
      emptyText: "No materials in this range.",
      columns: [
        { header: "Date", key: "date", width: 12, numFmt: DATE },
        { header: "Person", key: "person", width: 18 },
        { header: "Client", key: "client", width: 24, wrap: true },
        { header: "Material", key: "material", width: 30, wrap: true },
        { header: "Qty", key: "qty", width: 7, align: "right" },
        { header: "Unit", key: "unit", width: 8 },
        { header: "Price each", key: "price", width: 11, numFmt: MONEY, align: "right" },
        { header: "Amount", key: "amount", width: 11, numFmt: MONEY, align: "right" },
        { header: "Where from", key: "from", width: 20, wrap: true },
        { header: "Receipt sent in (same person, client, within 3 days)", key: "receipt", width: 36, wrap: true },
        { header: "Reimbursable", key: "reimb", width: 20, wrap: true },
      ],
      rows: mats,
    });
    if (held.length) {
      await brandedSheet(wb, used, {
        name: "Held back", title: "Held back, please fix", subtitle: "These entries were not included",
        columns: [...entryColumns(true), { header: "Why", key: "why", width: 34, wrap: true }],
        rows: held.map(({ e, reasons }) => ({ ...entryRow(e), why: reasons.join("; ") })),
      });
    }
    await download(wb, `QuickBooks Time Export ${from || ""} to ${to || ""}.xlsx`);
    return { sent: list, held };
  }

  // Consultant check: summary, things to check, by client, every visit
  async function exportConsultantCheck(res, { person, from, to, fileName, paid, hasAmounts }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const sub = `${person} · ${rangeText(from, to)}`;
    const t = res.totals;
    const summary = [
      { item: "Hours logged in the app", value: t.appHours, fmt: HOURS },
      { item: "Hours on their bill", value: t.billHours, fmt: HOURS },
      { item: "Difference (bill minus app)", value: t.diff, fmt: HOURS },
      ...(hasAmounts ? [
        { item: "Bill total", value: t.billAmount, fmt: MONEY },
        { item: "Paid so far", value: paid || 0, fmt: MONEY },
        { item: "Still owed", value: t.billAmount - (paid || 0), fmt: MONEY },
      ] : []),
      { item: "Visits to check", value: t.issues, fmt: "0" },
      { item: "Bill file", value: fileName || "", fmt: null },
    ];
    const ws = await brandedSheet(wb, used, {
      name: "Summary", title: "Consultant check", subtitle: sub,
      columns: [{ header: "", key: "item", width: 34 }, { header: "", key: "value", width: 30, align: "right" }],
      rows: summary.map((r) => ({ item: r.item, value: r.value })),
    });
    summary.forEach((r, i) => { if (r.fmt) ws.getRow(7 + i).getCell(2).numFmt = r.fmt; });
    const vcols = [
      { header: "Client", key: "client", width: 30, wrap: true },
      ...(res.useDates ? [{ header: "Date", key: "date", width: 12, numFmt: DATE }, { header: "Date in app", key: "appDate", width: 12, numFmt: DATE }] : []),
      { header: "App hours", key: "app", width: 11, numFmt: HOURS, align: "right" },
      { header: "Bill hours", key: "bill", width: 11, numFmt: HOURS, align: "right" },
      { header: "Result", key: "status", width: 28, wrap: true },
      ...(hasAmounts ? [{ header: "Billed", key: "amount", width: 12, numFmt: MONEY, align: "right" }] : []),
      { header: "On the bill", key: "billDesc", width: 40, wrap: true },
      { header: "In the app", key: "appDesc", width: 40, wrap: true },
    ];
    const vrow = (v) => ({ client: v.client, date: v.date ? fmtDate(v.date) : null, appDate: v.appDate ? fmtDate(v.appDate) : null, app: v.appHours, bill: v.billHours, status: v.status, amount: v.billAmount || null, billDesc: v.billDesc.join("; "), appDesc: v.appDesc.join("; ") });
    const issues = res.visits.filter((v) => !v.ok);
    await brandedSheet(wb, used, { name: "To check", title: "Things to check", subtitle: sub, columns: vcols, rows: issues.map(vrow), emptyText: "Everything matches." });
    await brandedSheet(wb, used, {
      name: "By client", title: "By client", subtitle: sub,
      columns: [
        { header: "Client", key: "client", width: 34, wrap: true },
        { header: "App hours", key: "app", width: 11, numFmt: HOURS, align: "right" },
        { header: "Bill hours", key: "bill", width: 11, numFmt: HOURS, align: "right" },
        { header: "Difference", key: "diff", width: 11, numFmt: HOURS, align: "right" },
        ...(hasAmounts ? [{ header: "Billed", key: "amount", width: 12, numFmt: MONEY, align: "right" }] : []),
        { header: "Visits to check", key: "issues", width: 14, align: "right" },
      ],
      rows: res.clients.map((x) => ({ client: x.client, app: x.appHours, bill: x.billHours, diff: x.diff, amount: x.billAmount, issues: x.issues || null })),
      totals: { client: "Total", app: t.appHours, bill: t.billHours, diff: t.diff, amount: hasAmounts ? t.billAmount : null, issues: t.issues },
    });
    await brandedSheet(wb, used, { name: "Every visit", title: "Every visit", subtitle: sub, columns: vcols, rows: res.visits.map(vrow) });
    await download(wb, `${person} - Consultant Check - ${from} to ${to}.xlsx`);
  }


  // =====================================================================
  // Receipts and bills
  // =====================================================================
  const RC_TYPE = { billable: "Billable", estimated: "Estimated job", overhead: "Field/Office Supplies" };
  const RC_PAID = { card: "Company card", personal: "Paid personally", account: "Invoice to pay" };
  const RC_STATUS = { to_review: "To review", entered: "Complete: in QuickBooks", duplicate: "Set aside: duplicate" };
  const paidText = (r) => (r.paid_with === "card" ? `${r.card_name || "Company card"}${r.card_last4 ? " " + r.card_last4 : ""}` : RC_PAID[r.paid_with] || r.paid_with);
  const sumAmt = (list) => list.reduce((s, r) => s + Number(r.amount), 0);
  const byReceiptDate = (a, b) => (a.purchase_date + (a.created_at || "")).localeCompare(b.purchase_date + (b.created_at || ""));
  const receiptColumns = (opts = {}) => [
    { header: "Date", key: "date", width: 12, numFmt: DATE },
    { header: "Vendor", key: "vendor", width: 26, wrap: true },
    { header: "Receipt / Invoice #", key: "ref", width: 14 },
    { header: "Amount", key: "amount", width: 12, numFmt: MONEY, align: "right" },
    ...(opts.noClient ? [] : [{ header: "Client", key: "client", width: 28, wrap: true }]),
    { header: "Type", key: "type", width: 14 },
    { header: "Paid with", key: "paid", width: 18 },
    { header: "Reimbursable", key: "reimb", width: 14 },
    { header: "Reason for purchase", key: "notes", width: 36, wrap: true },
    { header: "Note for invoicing", key: "invnote", width: 30, wrap: true },
    { header: "Sent in by", key: "person", width: 18 },
    { header: "Sent in", key: "sent", width: 17, numFmt: "mm/dd/yyyy h:mm AM/PM" },
    { header: "QuickBooks", key: "status", width: 20 },
    { header: "Billed", key: "billed", width: 12, numFmt: DATE },
    ...(opts.flags ? [{ header: "Check", key: "check", width: 34, wrap: true }] : []),
  ];
  const receiptRow = (r, opts = {}) => ({
    date: fmtDate(r.purchase_date),
    vendor: r.vendor + (r.kind === "bill" ? " (invoice)" : ""),
    ref: r.ref_number || "",
    amount: Number(r.amount),
    client: r.cost_type === "overhead" ? "Field/Office Supplies" : (r.client_name || "") + (r.property && r.property !== r.client_name ? ` · ${r.property}` : "") + (r.split_group ? ` (split, receipt total $${Number(r.split_total).toFixed(2)})` : ""),
    invnote: r.invoice_note || "",
    type: RC_TYPE[r.cost_type] || r.cost_type,
    paid: paidText(r),
    reimb: r.reimbursable ? (r.reimbursed_at ? `Paid back ${fmtDate(r.reimbursed_at).toLocaleDateString()}` : "Yes") : "",
    sent: r.created_at ? new Date(r.created_at) : null,
    notes: r.notes || "",
    person: r.person_name,
    status: (RC_STATUS[r.status] || r.status) + (r.qb_entered_at ? " " + fmtDate(r.qb_entered_at).toLocaleDateString() : ""),
    billed: r.billed_at ? fmtDate(r.billed_at) : null,
    check: [...((opts.flags && opts.flags[r.id]) || []).map((m) => `Possible duplicate: ${m.reason}`), ...((opts.overlaps && opts.overlaps[r.id]) ? ["Materials also logged on a time entry"] : [])].join("; "),
  });

  // Receipts to edit in Excel and upload again. The Receipt ID column ties each row back to the app.
  const SHEET_TYPE = RC_TYPE;
  async function exportReceiptSheet(list, { title, subtitle, filename }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const rows = list.slice().sort(byReceiptDate);
    const columns = [
      { header: "Receipt ID", key: "id", width: 12 },
      { header: "Date", key: "date", width: 12, numFmt: DATE },
      { header: "Vendor", key: "vendor", width: 26, wrap: true },
      { header: "Receipt / Invoice #", key: "ref", width: 14 },
      { header: "Amount", key: "amount", width: 12, numFmt: MONEY, align: "right" },
      { header: "Client", key: "client", width: 28, wrap: true },
      { header: "Billing", key: "billing", width: 16 },
      { header: "Reimbursable", key: "reimb", width: 13 },
      { header: "Reason for purchase", key: "notes", width: 36, wrap: true },
      { header: "Note for invoicing", key: "invnote", width: 30, wrap: true },
      { header: "Paid with", key: "paid", width: 18 },
      { header: "Split receipt total", key: "split", width: 13, numFmt: MONEY, align: "right" },
      { header: "Sent in by", key: "person", width: 18 },
      { header: "QuickBooks", key: "status", width: 20 },
      { header: "Billed", key: "billed", width: 12, numFmt: DATE },
    ];
    const ws = await brandedSheet(wb, used, {
      name: "Receipts", title, subtitle: subtitle || "Edit the white columns, then upload this file in the app", columns,
      rows: rows.map((r) => ({
        id: r.id, date: fmtDate(r.purchase_date), vendor: r.vendor, ref: r.ref_number || "", amount: Number(r.amount),
        client: r.cost_type === "overhead" ? "" : r.client_name || "", billing: SHEET_TYPE[r.cost_type] || r.cost_type,
        reimb: r.reimbursable ? "Yes" : "No", notes: r.notes || "", invnote: r.invoice_note || "", paid: paidText(r),
        split: r.split_group ? Number(r.split_total) : null, person: r.person_name,
        status: (RC_STATUS[r.status] || r.status) + (r.qb_entered_at ? " " + fmtDate(r.qb_entered_at).toLocaleDateString() : ""),
        billed: r.billed_at ? fmtDate(r.billed_at) : null,
      })),
      emptyText: "No receipts in these dates.",
    });
    // Gray headers on the columns the upload doesn't read
    const readOnly = new Set(["id", "paid", "split", "person", "status", "billed"]);
    columns.forEach((c, i) => {
      if (!readOnly.has(c.key)) return;
      const h = ws.getRow(6).getCell(i + 1);
      h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF8A8A8A" } };
      for (let r = 7; r < 7 + rows.length; r++) ws.getRow(r).getCell(i + 1).font = { name: FONT, size: 9, color: { argb: GRAY } };
    });
    await brandedSheet(wb, used, {
      name: "How to edit", title: "How to edit this sheet", subtitle: "Then upload it in the app: Receipts > Upload changes",
      columns: [{ header: "", key: "n", width: 5 }, { header: "What to do", key: "t", width: 110, wrap: true }],
      rows: [
        "Change any of the columns with brown headers: Date, Vendor, Receipt / Invoice #, Amount, Client, Billing, Reimbursable, Reason for purchase and Note for invoicing.",
        "Billing must be Billable, Estimated job or Field/Office Supplies. Leave Client blank for Field/Office Supplies. Reimbursable is Yes or No.",
        "Type the client's name exactly as it is in the app.",
        "Don't change or delete the Receipt ID column. Gray columns are for reference; changes there are ignored.",
        "Adding or deleting rows here doesn't add or delete receipts. Send new receipts in through the app.",
        "Split receipts: change each client's reason or note here, but change the amounts in the app so they still add up.",
        "Receipts already handled by the office can only be changed by an admin.",
        "In the app, open Receipts, tap Upload changes and choose this file. You'll see every change before anything is saved.",
      ].map((t, i) => ({ n: i + 1, t })),
    });
    await download(wb, filename);
  }

  // The review queue as it's filtered on screen
  async function exportReceipts(list, { title, subtitle, filename, flags, overlaps }) {
    const wb = new ExcelJS.Workbook();
    const rows = list.slice().sort(byReceiptDate);
    await brandedSheet(wb, new Set(), {
      name: "Receipts", title, subtitle, columns: receiptColumns({ flags: true }),
      rows: rows.map((r) => receiptRow(r, { flags, overlaps })), emptyText: "No receipts match these filters.",
      totals: { vendor: `${rows.length} receipts`, amount: sumAmt(rows) },
    });
    await download(wb, filename);
  }

  // Billable costs not billed to the client yet: a summary tab, then one tab per client
  async function exportUnbilledCosts(list, { from, to }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const sub = `Billable, not billed yet · ${rangeText(from, to)}`;
    const groups = new Map();
    list.slice().sort(byReceiptDate).forEach((r) => {
      const k = r.client_name || "No client";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    const names = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));
    await brandedSheet(wb, used, {
      name: "Summary", title: "Unbilled client costs", subtitle: sub,
      columns: [
        { header: "Client", key: "client", width: 36, wrap: true },
        { header: "Receipts", key: "count", width: 10, align: "right" },
        { header: "Oldest", key: "oldest", width: 12, numFmt: DATE },
        { header: "Not in QuickBooks yet", key: "open", width: 14, numFmt: MONEY, align: "right" },
        { header: "Total cost", key: "amount", width: 14, numFmt: MONEY, align: "right" },
      ],
      rows: names.map((n) => { const g = groups.get(n); return { client: n, count: g.length, oldest: fmtDate(g[0].purchase_date), open: sumAmt(g.filter((r) => r.status !== "entered")) || null, amount: sumAmt(g) }; }),
      totals: { client: "Total", count: list.length, open: sumAmt(list.filter((r) => r.status !== "entered")), amount: sumAmt(list) },
    });
    for (const n of names) {
      const g = groups.get(n);
      await brandedSheet(wb, used, {
        name: n, title: n, subtitle: sub, columns: receiptColumns({ noClient: true }),
        rows: g.map((r) => receiptRow(r)), totals: { vendor: "Total", amount: sumAmt(g) },
      });
    }
    await download(wb, `Harmony Horticulture Unbilled Client Costs ${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  // Pairs that look like the same purchase, side by side
  async function exportReceiptDuplicates(pairs, overlaps) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const LEVEL = { strong: "Very likely", likely: "Likely", possible: "Possible" };
    const side = (r) => `${r.vendor} · ${fmtDate(r.purchase_date).toLocaleDateString()}${r.ref_number ? " · #" + r.ref_number : ""}\n${r.cost_type === "overhead" ? "Field/Office Supplies" : r.client_name} · ${r.person_name}\n${RC_STATUS[r.status]}`;
    await brandedSheet(wb, used, {
      name: "Likely duplicates", title: "Likely duplicates", subtitle: `${pairs.length} pairs to check · nothing has been changed`,
      columns: [
        { header: "How likely", key: "level", width: 12 },
        { header: "Why", key: "reason", width: 30, wrap: true },
        { header: "First sent in", key: "a", width: 40, wrap: true },
        { header: "Amount", key: "aAmt", width: 12, numFmt: MONEY, align: "right" },
        { header: "Sent in again", key: "b", width: 40, wrap: true },
        { header: "Amount", key: "bAmt", width: 12, numFmt: MONEY, align: "right" },
      ],
      rows: pairs.map((p) => ({ level: LEVEL[p.level], reason: p.reason, a: side(p.a), aAmt: Number(p.a.amount), b: side(p.b), bAmt: Number(p.b.amount) })),
      emptyText: "No likely duplicates.",
    });
    await brandedSheet(wb, used, {
      name: "Materials logged too", title: "Materials logged too", subtitle: "Receipts where materials were also logged on a time entry for the same client within a day",
      columns: [
        { header: "Receipt date", key: "date", width: 12, numFmt: DATE },
        { header: "Vendor", key: "vendor", width: 24, wrap: true },
        { header: "Amount", key: "amount", width: 12, numFmt: MONEY, align: "right" },
        { header: "Client", key: "client", width: 28, wrap: true },
        { header: "Receipt sent in by", key: "person", width: 18 },
        { header: "Time entries with materials", key: "hits", width: 60, wrap: true },
      ],
      rows: overlaps.map(({ r, hits }) => ({ date: fmtDate(r.purchase_date), vendor: r.vendor, amount: Number(r.amount), client: r.client_name, person: r.person_name, hits: hits.map((h) => `${fmtDate(h.date).toLocaleDateString()}, ${h.person}: ${h.materials}`).join("\n") })),
      emptyText: "None.",
    });
    await download(wb, `Harmony Horticulture Likely Duplicate Receipts ${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  // One month: a tab per card, then paid personally, then vendor bills
  async function exportReceiptsByCard(list, { from, to, month }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const live = list.filter((r) => r.status !== "duplicate").sort(byReceiptDate);
    const groups = new Map();
    const add = (k, r) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); };
    live.forEach((r) => {
      if (r.paid_with === "account") add("Invoices to pay", r);
      else if (r.paid_with === "personal") add("Paid personally", r);
      else add(r.card_name ? r.card_name + (r.card_last4 ? " " + r.card_last4 : "") : r.card_last4 ? `Card ${r.card_last4}` : "Card (no number)", r);
    });
    const order = (k) => (k === "Paid personally" ? "1" : k === "Invoices to pay" ? "2" : "0" + k);
    const keys = Array.from(groups.keys()).sort((a, b) => order(a).localeCompare(order(b)));
    const sub = `${month} · ${rangeText(from, to)}`;
    await brandedSheet(wb, used, {
      name: "Summary", title: "Receipts by card", subtitle: sub,
      columns: [
        { header: "", key: "k", width: 26 },
        { header: "Receipts", key: "count", width: 10, align: "right" },
        { header: "Billable", key: "billable", width: 13, numFmt: MONEY, align: "right" },
        { header: "Estimated job", key: "estimated", width: 13, numFmt: MONEY, align: "right" },
        { header: "Field/Office Supplies", key: "overhead", width: 13, numFmt: MONEY, align: "right" },
        { header: "Total", key: "amount", width: 13, numFmt: MONEY, align: "right" },
        { header: "To review", key: "open", width: 10, align: "right" },
      ],
      rows: keys.map((k) => { const g = groups.get(k); const t = (c) => sumAmt(g.filter((r) => r.cost_type === c)); return { k, count: g.length, billable: t("billable"), estimated: t("estimated"), overhead: t("overhead"), amount: sumAmt(g), open: g.filter((r) => r.status === "to_review").length || null }; }),
      totals: { k: "Total", count: live.length, amount: sumAmt(live) },
      emptyText: "Nothing sent in this month.",
    });
    for (const k of keys) {
      const g = groups.get(k);
      await brandedSheet(wb, used, { name: k, title: k, subtitle: sub, columns: receiptColumns(), rows: g.map((r) => receiptRow(r)), totals: { vendor: "Total", amount: sumAmt(g) } });
    }
    const dups = list.filter((r) => r.status === "duplicate");
    if (dups.length) await brandedSheet(wb, used, { name: "Set aside", title: "Set aside as duplicates", subtitle: `${sub} · not counted above`, columns: receiptColumns(), rows: dups.map((r) => receiptRow(r)) });
    await download(wb, `Harmony Horticulture Receipts by Card ${month}.xlsx`);
  }

  // Reimbursable receipts by the person to pay back
  async function exportReimbursable(list, { from, to, open }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const sub = `${open ? "Not paid back yet" : "All reimbursable"} · ${rangeText(from, to)}`;
    const groups = new Map();
    list.slice().sort(byReceiptDate).forEach((r) => { const k = r.person_name || "Someone"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const names = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));
    const owed = (g) => sumAmt(g.filter((r) => !r.reimbursed_at));
    await brandedSheet(wb, used, {
      name: "Summary", title: "Reimbursable receipts", subtitle: sub,
      columns: [
        { header: "Person", key: "person", width: 28 },
        { header: "Receipts", key: "count", width: 10, align: "right" },
        { header: "Total", key: "amount", width: 14, numFmt: MONEY, align: "right" },
        { header: "Still to pay back", key: "owed", width: 16, numFmt: MONEY, align: "right" },
      ],
      rows: names.map((n) => { const g = groups.get(n); return { person: n, count: g.length, amount: sumAmt(g), owed: owed(g) }; }),
      totals: { person: "Total", count: list.length, amount: sumAmt(list), owed: owed(list) },
    });
    for (const n of names) {
      const g = groups.get(n);
      await brandedSheet(wb, used, { name: n, title: n, subtitle: sub, columns: receiptColumns(), rows: g.map((r) => receiptRow(r)), totals: { vendor: "Total", amount: sumAmt(g) } });
    }
    await download(wb, `Harmony Horticulture Reimbursable Receipts ${from || "start"} to ${to || "today"}.xlsx`);
  }


  // Mileage: a summary per person, then every trip
  async function exportMileage(trips, { from, to, title }) {
    const wb = new ExcelJS.Workbook();
    const used = new Set();
    const list = trips.slice().sort((a, b) => (a.person_name || "").localeCompare(b.person_name || "") || a.trip_date.localeCompare(b.trip_date));
    const people = Array.from(new Set(list.map((t) => t.person_name)));
    const sum = (arr, k) => arr.reduce((n, t) => n + (t[k] || 0), 0);
    const range = `${from} to ${to}`;
    await brandedSheet(wb, used, {
      name: "Summary", title: title || "Mileage", subtitle: range,
      columns: [
        { header: "Person", key: "person", width: 24 },
        { header: "Trips", key: "count", width: 8, align: "right" },
        { header: "Miles", key: "miles", width: 10, numFmt: "#,##0.0", align: "right" },
        { header: "Amount", key: "amount", width: 12, numFmt: MONEY, align: "right" },
        { header: "Not paid yet", key: "unpaid", width: 13, numFmt: MONEY, align: "right" },
      ],
      rows: people.map((p) => { const mine = list.filter((t) => t.person_name === p); return { person: p, count: mine.length, miles: sum(mine, "total_miles"), amount: sum(mine, "amount"), unpaid: sum(mine.filter((t) => !t.paid_at), "amount") }; }),
      totals: { person: "Total", count: list.length, miles: sum(list, "total_miles"), amount: sum(list, "amount"), unpaid: sum(list.filter((t) => !t.paid_at), "amount") },
      emptyText: "No trips in this range.",
    });
    await brandedSheet(wb, used, {
      name: "Trips", title: "Every trip", subtitle: range,
      columns: [
        { header: "Person", key: "person", width: 20 },
        { header: "Date", key: "date", width: 12, numFmt: DATE },
        { header: "Where", key: "where", width: 28, wrap: true },
        { header: "Miles", key: "miles", width: 9, numFmt: "#,##0.0", align: "right" },
        { header: "Round trip", key: "rt", width: 10 },
        { header: "Miles paid", key: "total", width: 10, numFmt: "#,##0.0", align: "right" },
        { header: "Rate", key: "rate", width: 9, numFmt: "$0.000", align: "right" },
        { header: "Amount", key: "amount", width: 11, numFmt: MONEY, align: "right" },
        { header: "Paid", key: "paid", width: 12, numFmt: DATE },
        { header: "Note", key: "note", width: 30, wrap: true },
      ],
      rows: list.map((t) => ({ person: t.person_name, date: fmtDate(t.trip_date), where: t.where, miles: t.miles, rt: t.round_trip ? "Yes" : "No", total: t.total_miles, rate: t.rate, amount: t.amount, paid: t.paid_at ? new Date(t.paid_at) : null, note: t.note || "" })),
      totals: { person: "Total", total: sum(list, "total_miles"), amount: sum(list, "amount") },
      emptyText: "No trips in this range.",
    });
    await download(wb, `${title || "Mileage"} ${range}.xlsx`);
  }

  window.Exports = { exportMileage, exportEntries, exportYear, exportTimeByPerson, exportClientSummary, exportAllClientSummaries, exportQuickBooks, quickBooksCheck, exportConsultantCheck, exportReceipts, exportReceiptSheet, exportUnbilledCosts, exportReceiptDuplicates, exportReceiptsByCard, exportReimbursable };
})();
