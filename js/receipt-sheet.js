// =====================================================================
// Receipts spreadsheet round trip: read a downloaded receipts sheet that
// someone edited in Excel, and work out what changed. Nothing is saved
// here; the app shows the changes and saves them through the store.
//
// The sheet is the one Exports.exportReceiptSheet makes: a "Receipts" tab
// with a header row that starts with "Receipt ID". Only these columns are
// read back: Date, Vendor, Receipt / Invoice #, Amount, Client, Billing,
// Reimbursable, Reason for purchase, Note for invoicing.
// =====================================================================
(function (root) {
  const HEADERS = {
    id: "receipt id", date: "date", vendor: "vendor", ref: "receipt / invoice #", amount: "amount",
    client: "client", billing: "billing", reimb: "reimbursable", notes: "reason for purchase", invnote: "note for invoicing",
  };
  const LABELS = {
    purchase_date: "Date", vendor: "Vendor", ref_number: "Receipt / Invoice #", amount: "Amount", client_id: "Client",
    cost_type: "Billing", reimbursable: "Reimbursable", notes: "Reason", invoice_note: "Note for invoicing",
  };
  const text = (v) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)).replace(/\s+/g, " ").trim();
  const pad = (n) => String(n).padStart(2, "0");
  const cents = (v) => Math.round(Number(v) * 100);

  // A cell from the sheet as YYYY-MM-DD, or "" if it isn't a date
  function toISO(v) {
    if (v instanceof Date && !isNaN(v)) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
    if (typeof v === "number" && v > 20000 && v < 80000) return toISO(new Date(Date.UTC(1899, 11, 30) + Math.round(v * 864e5)));
    const s = text(v);
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
    if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${pad(m[1])}-${pad(m[2])}`;
    return "";
  }
  function toAmount(v) {
    if (typeof v === "number") return v;
    const s = text(v).replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1").replace(/^[−–]/, "-");
    return s === "" || isNaN(Number(s)) ? NaN : Number(s);
  }
  function toBilling(v) {
    const s = text(v).toLowerCase();
    if (!s) return "";
    if (s.startsWith("bill")) return "billable";
    if (s.startsWith("est")) return "estimated";
    if (s.includes("field") || s.includes("office") || s.includes("supplies") || s.includes("overhead")) return "overhead";
    return null;
  }
  function toYesNo(v) {
    const s = text(v).toLowerCase();
    if (s === "" || s === "no" || s === "n" || s === "false" || s === "0") return false;
    if (s === "yes" || s === "y" || s === "true" || s === "1" || s.startsWith("paid back")) return true;
    return null;
  }

  // sheets: [{ name, rows }] from XlsxLite.read (or rows of an ExcelJS sheet)
  function parse(sheets) {
    const list = Array.isArray(sheets[0]) ? [{ name: "Receipts", rows: sheets }] : sheets;
    for (const sh of list) {
      const hi = sh.rows.findIndex((r) => r.some((c) => text(c).toLowerCase() === HEADERS.id));
      if (hi < 0) continue;
      const head = sh.rows[hi].map((c) => text(c).toLowerCase());
      const col = {};
      Object.entries(HEADERS).forEach(([k, h]) => { col[k] = head.indexOf(h); });
      const out = [];
      sh.rows.slice(hi + 1).forEach((r, i) => {
        const id = text(r[col.id]);
        if (!/^[0-9a-f-]{8,}$/i.test(id)) return; // totals, notes and blank rows
        const get = (k) => (col[k] >= 0 ? r[col[k]] : undefined);
        out.push({
          line: hi + i + 2, id,
          date: get("date"), vendor: get("vendor"), ref: get("ref"), amount: get("amount"), client: get("client"),
          billing: get("billing"), reimb: get("reimb"), notes: get("notes"), invnote: get("invnote"),
          has: Object.fromEntries(Object.keys(HEADERS).map((k) => [k, col[k] >= 0])),
        });
      });
      return out;
    }
    throw new Error("This doesn't look like a receipts sheet from the app. Download one from Receipts, edit it, and upload that file.");
  }

  // Compare the sheet with the receipts in the app.
  // current: receipts the person may change; clients: the client list; admin: true for admins
  // Returns { changes: [{ r, patch, fields: [{ label, from, to }] }], skipped: [{ line, vendor, why }], unchanged }
  function diff(sheetRows, current, clients, { admin } = {}) {
    const byId = new Map(current.map((r) => [r.id, r]));
    const clientByName = (name) => {
      const n = name.toLowerCase();
      return clients.find((c) => c.active && c.name.toLowerCase() === n) || clients.find((c) => c.name.toLowerCase() === n)
        || clients.find((c) => (c.qb_name || "").toLowerCase() === n);
    };
    const clientName = (id) => { const c = clients.find((x) => x.id === id); return c ? c.name : ""; };
    const changes = [], skipped = [];
    let unchanged = 0;
    const seen = new Set();
    sheetRows.forEach((s) => {
      const r = byId.get(s.id);
      const label = text(s.vendor) || "Row";
      if (seen.has(s.id)) return skipped.push({ line: s.line, vendor: label, why: "This receipt is in the sheet twice. Only the first row was used." });
      seen.add(s.id);
      if (!r) return skipped.push({ line: s.line, vendor: label, why: admin ? "Not found in the app. It may have been deleted." : "Not one of your receipts, or it was deleted." });
      const patch = {}, fields = [], problems = [];
      const set = (key, to, fromShow, toShow) => { patch[key] = to; fields.push({ label: LABELS[key], from: fromShow, to: toShow }); };

      if (s.has.date) {
        const d = toISO(s.date);
        if (!d) problems.push("the date isn't a date");
        else if (d !== r.purchase_date) set("purchase_date", d, r.purchase_date, d);
      }
      if (s.has.vendor) {
        const v = text(s.vendor).replace(/ \(invoice\)$/i, "");
        if (!v) problems.push("the vendor is blank");
        else if (v !== r.vendor) set("vendor", v, r.vendor, v);
      }
      if (s.has.ref) {
        const v = text(s.ref);
        if (v !== (r.ref_number || "")) set("ref_number", v || null, r.ref_number || "(blank)", v || "(blank)");
      }
      if (s.has.amount) {
        const a = toAmount(s.amount);
        if (isNaN(a) || a === 0) problems.push("the amount isn't a number");
        else if (cents(a) !== cents(r.amount)) {
          if (r.split_group) problems.push("the amount of one part of a split receipt can only be changed in the app (the parts have to add up)");
          else set("amount", a, Number(r.amount).toFixed(2), a.toFixed(2));
        }
      }
      let costType = r.cost_type;
      if (s.has.billing) {
        const b = toBilling(s.billing);
        if (b === null || b === "") problems.push(`Billing should be Billable, Estimated job or Field/Office Supplies`);
        else if (b !== r.cost_type) {
          if (b === "overhead" && r.split_group) problems.push("one part of a split receipt can't be Field/Office Supplies");
          else { costType = b; set("cost_type", b, LABELS_TYPE[r.cost_type] || r.cost_type, LABELS_TYPE[b]); }
        }
      }
      if (s.has.client && costType !== "overhead") {
        const name = text(s.client).replace(/ \(split, receipt total .*\)$/i, "").replace(/ · .*$/, "");
        if (!name) problems.push("the client is blank");
        else {
          const c = clientByName(name);
          if (!c) problems.push(`there's no client called "${name}"`);
          else if (c.id !== r.client_id) set("client_id", c.id, r.client_name || clientName(r.client_id) || "(none)", c.name);
        }
      } else if (costType !== "overhead" && r.cost_type === "overhead") problems.push("pick a client for it");
      if (costType === "overhead" && r.cost_type !== "overhead") patch.client_id = null;
      if (s.has.reimb) {
        const y = toYesNo(s.reimb);
        if (y === null) problems.push("Reimbursable should be Yes or No");
        else if (y !== !!r.reimbursable) set("reimbursable", y, r.reimbursable ? "Yes" : "No", y ? "Yes" : "No");
      }
      if (s.has.notes) {
        const v = text(s.notes);
        if (!v) problems.push("the reason is blank");
        else if (v !== text(r.notes)) set("notes", v, r.notes || "(blank)", v);
      }
      if (s.has.invnote) {
        const v = text(s.invnote);
        if (v !== text(r.invoice_note)) set("invoice_note", v || null, r.invoice_note || "(blank)", v || "(blank)");
      }

      if (problems.length) return skipped.push({ line: s.line, vendor: r.vendor, date: r.purchase_date, why: "Not changed: " + problems.join("; ") + "." });
      if (!fields.length) { unchanged++; return; }
      if (!admin && r.status !== "to_review") return skipped.push({ line: s.line, vendor: r.vendor, date: r.purchase_date, why: "Already handled by the office, so only an admin can change it." });
      changes.push({ r, patch, fields });
    });
    return { changes, skipped, unchanged };
  }
  const LABELS_TYPE = { billable: "Billable", estimated: "Estimated job", overhead: "Field/Office Supplies" };

  // The full receipt to save: what's in the app, with the sheet's changes on top
  function toSave(r, patch) {
    return {
      id: r.id, vendor: r.vendor, amount: r.amount, purchase_date: r.purchase_date, cost_type: r.cost_type, client_id: r.client_id,
      notes: r.notes, card_last4: r.card_last4 || null, ref_number: r.ref_number || null, reimbursable: !!r.reimbursable, invoice_note: r.invoice_note || null,
      ...patch,
    };
  }

  root.ReceiptSheet = { parse, diff, toSave, toISO, toAmount };
})(typeof window !== "undefined" ? window : globalThis);
