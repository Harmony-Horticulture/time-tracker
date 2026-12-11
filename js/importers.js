// =====================================================================
// Reading the lists Harmony already keeps elsewhere:
//  - Materials Price List (Google Sheet, downloaded as .xlsx or .csv)
//  - QuickBooks Products and Services export (.csv or .xlsx)
//  - QuickBooks Customer Contact List (.csv or .xlsx), matched on full name
//  - QuickBooks Vendor Contact List (.csv or .xlsx), matched on vendor name
// Works in the browser and in Node (used to build supabase/04 seed data).
// =====================================================================
(function (root) {
  const clean = (v) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim();

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", inQ = false;
    text = String(text).replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') inQ = false;
        else field += c;
      } else if (c === '"') inQ = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((c) => clean(c) !== ""));
  }

  // Reads an uploaded .csv or .xlsx File into rows of cell text (browser only)
  async function readFileRows(file) {
    if (/\.csv$/i.test(file.name) || file.type === "text/csv") return parseCSV(await file.text());
    const wb = new root.ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const out = [];
      for (let c = 1; c <= r.cellCount; c++) {
        const v = r.getCell(c).value;
        out.push(v && typeof v === "object" ? (v.text || v.result || (v.richText ? v.richText.map((t) => t.text).join("") : "")) : v);
      }
      rows.push(out.map((x) => (x == null ? "" : String(x))));
    });
    return rows;
  }

  // ---------- money like "$ .08 cents / ft", "$. 2.60 / lid", "$12.00 / 8 oz" ----------
  function parseCharge(text) {
    const first = clean(text).split("=")[0];
    if (!first) return { price: null, unit: "" };
    const [amountPart, ...unitParts] = first.split("/");
    let num = amountPart.replace(/\$|cents?|'/gi, "").replace(/\s+/g, "");
    const m = num.match(/^\.(\d+\.\d+)$/); // "$. 2.60" means 2.60
    if (m) num = m[1];
    const price = parseFloat(num);
    return { price: isNaN(price) ? null : Math.round(price * 100) / 100, unit: clean(unitParts.join("/")) };
  }
  const money = (t) => parseCharge(t).price;

  // ---------- Materials Price List ----------
  function parseMaterialsSheet(rows) {
    const h = rows.findIndex((r) => /^item/i.test(clean(r[0])));
    const out = new Map();
    rows.slice(h + 1).forEach((r) => {
      const name = clean(r[0]);
      const store = clean(r[1]);
      if (!name || /mark-?up|guide/i.test(name) || /\$/.test(store)) return; // skip the markup guide rows
      const unitSize = clean(r[3]);
      let chargeText = clean(r[6]) || clean(r[5]);
      let { price, unit } = parseCharge(chargeText);
      if (price == null && clean(r[4])) { // only a marked-up price for the whole package
        price = money(r[4]);
        unit = clean(unitSize.replace(/^\//, ""));
        chargeText = clean(r[4]) + (unitSize ? " / " + unit : "");
      }
      const item = { name, store, unit: unit || "each", price, cost: money(r[2]), unit_size: unitSize, client_charge: chargeText };
      const key = name.toLowerCase();
      const prev = out.get(key);
      if (!prev || item.price != null || prev.price == null) out.set(key, item); // later priced rows win
    });
    return Array.from(out.values());
  }

  // ---------- QuickBooks Products and Services ----------
  // people: [{ name: "Robbie Stephens" }, ...]; an item naming someone is only offered to them
  const ACTIVE_CATEGORIES = ["consulting time", "labor", "labor + materials"];
  function findPerson(text, people) {
    const t = " " + text.toLowerCase() + " ";
    let hit = people.find((p) => p.name && t.includes(" " + p.name.toLowerCase()));
    if (!hit) hit = people.find((p) => p.name && new RegExp("\\b" + p.name.split(" ")[0].toLowerCase() + "\\b").test(t));
    return hit ? hit.name : null;
  }
  function parseQuickBooksServices(rows, people) {
    const head = rows[0].map((c) => clean(c).toLowerCase());
    const col = (n) => head.indexOf(n);
    const iName = col("product/service name"), iType = col("item type"), iCat = col("category"), iPrice = col("price"),
      iIncome = col("income account"), iDesc = col("sales description"), iSupp = col("preferred supplier");
    if (iName < 0 || iType < 0) throw new Error("This doesn't look like a QuickBooks Products and Services export.");
    return rows.slice(1).filter((r) => clean(r[iType]).toLowerCase() === "service").map((r, i) => {
      const name = clean(r[iName]);
      const category = iCat >= 0 ? clean(r[iCat]) : "";
      const desc = iDesc >= 0 ? clean(r[iDesc]) : "";
      return {
        name,
        category,
        qb_item: category ? `${category}:${name}` : name,
        for_person: findPerson(`${name} ${desc} ${iSupp >= 0 ? clean(r[iSupp]) : ""}`, people),
        rate: iPrice >= 0 ? money(r[iPrice]) : null,
        billable: !/non.?billable/i.test(iIncome >= 0 ? r[iIncome] : ""),
        active: ACTIVE_CATEGORIES.includes(category.toLowerCase()),
        help_text: desc,
        sort_order: i + 1,
      };
    });
  }

  // ---------- QuickBooks contact lists ----------
  // "Phone:(480) 860-1918 Mobile:(602) 315-9291" -> "(480) 860-1918, mobile (602) 315-9291"
  function tidyPhone(text) {
    const t = clean(text);
    if (!t) return "";
    const parts = [];
    const re = /(phone|mobile|fax|other|alt\.? ?phone|work)\s*:\s*([^:]*?)(?=\s+(?:phone|mobile|fax|other|alt\.? ?phone|work)\s*:|$)/gi;
    let m, any = false;
    while ((m = re.exec(t))) {
      any = true;
      const kind = m[1].toLowerCase(), num = clean(m[2]);
      if (!num || kind === "fax") continue;
      parts.push(kind === "phone" ? num : `${kind} ${num}`);
    }
    return any ? parts.join(", ") : t;
  }
  // "Ana & Brian  Wells" -> "Ana & Brian Wells"; blank when it only repeats the customer name
  function contactName(full, name) {
    const c = clean(full);
    const k = (x) => clean(x).toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();
    return c && k(c) !== k(name) ? c : "";
  }
  const firstEmail = (t) => (clean(t).split(/[,;\s]+/).find((x) => /.+@.+\..+/.test(x)) || "");
  // QuickBooks puts the date the report was run under the list, e.g. "Tuesday, November 17, 2026 07:23 PM GMT-07:00"
  const isRunDate = (n) => /^(mon|tues|wednes|thurs|fri|satur|sun)day, .*\d{4}/i.test(n) || /GMT[+-]\d/.test(n);
  // "United States" alone is QuickBooks's empty address
  const tidyAddress = (t) => { const a = clean(String(t == null ? "" : t).replace(/_x000[dDaA]_/g, " ")).replace(/,?\s+(USA|US|U\.S\.A\.?|United States)$/i, ""); return /^(united states|us|usa|u\.s\.a\.?)$/i.test(a) ? "" : a; };

  // ---------- QuickBooks customers (full name is the unique key) ----------
  // Reads the Customer Contact List (or the customer list from Sales > Customers):
  // name, email, phone, contact name, bill and ship addresses when the file has them.
  function parseQuickBooksCustomers(rows) {
    const hi = rows.findIndex((r) => r.some((c) => /full ?name|^customer$|^name$|display name/i.test(clean(c))));
    if (hi < 0) throw new Error("Couldn't find a customer name column. Export the customer list from QuickBooks and try again.");
    const head = rows[hi].map((c) => clean(c).toLowerCase());
    const pick = ["customer full name", "full name", "fullname", "customer", "name", "display name"].map((n) => head.indexOf(n)).find((i) => i >= 0);
    // The contact's name (QuickBooks "Full name" next to "Customer full name"), used to find clients first added under a person's name
    const contactCol = head[pick] === "customer full name" ? head.indexOf("full name") : -1;
    const find = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0 && i !== pick) return i; } return -1; };
    const iEmail = find("email", "email address"), iPhone = find("phone numbers", "phone", "phone number"), iMobile = find("mobile");
    const iBill = find("bill address", "billing address"), iShip = find("ship address", "shipping address");
    const seen = new Set();
    const out = [];
    rows.slice(hi + 1).forEach((r) => {
      const n = clean(r[pick]);
      if (!n || /^total/i.test(n) || seen.has(n.toLowerCase()) || isRunDate(n)) return;
      seen.add(n.toLowerCase());
      const row = { full_name: n };
      if (contactCol >= 0 && clean(r[contactCol])) row.contact = clean(r[contactCol]);
      const email = iEmail >= 0 ? firstEmail(r[iEmail]) : "";
      const phone = [iPhone >= 0 ? tidyPhone(r[iPhone]) : "", iMobile >= 0 && clean(r[iMobile]) ? "mobile " + clean(r[iMobile]) : ""].filter(Boolean).join(", ");
      const bill = iBill >= 0 ? tidyAddress(r[iBill]) : "", ship = iShip >= 0 ? tidyAddress(r[iShip]) : "";
      if (email) row.email = email.toLowerCase();
      if (phone) row.phone = phone;
      if (bill) row.bill_address = bill;
      if (ship) row.ship_address = ship;
      out.push(row);
    });
    return out;
  }
  // What goes to import_clients: the contact name only when it isn't just the customer name again
  function customerImportRows(rows) {
    return rows.map((r) => {
      const o = { full_name: r.full_name };
      const c = contactName(r.contact, r.full_name);
      if (c) o.contact = c;
      ["email", "phone", "bill_address", "ship_address"].forEach((k) => { if (r[k]) o[k] = r[k]; });
      return o;
    });
  }

  // ---------- QuickBooks vendors (vendor display name is the unique key) ----------
  // Reads the Vendor Contact List (Reports > Vendor Contact List, or Expenses > Vendors > Export).
  // Tax IDs are left out on purpose.
  function parseQuickBooksVendors(rows) {
    const hi = rows.findIndex((r) => r.some((c) => /^vendor( display name)?$/i.test(clean(c))));
    if (hi < 0) throw new Error("Couldn't find a Vendor column. In QuickBooks, run the Vendor Contact List report, export it to Excel, and try again.");
    const head = rows[hi].map((c) => clean(c).toLowerCase());
    const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
    const iName = col("vendor", "vendor display name"), iCo = col("company", "company name"), iPhone = col("phone numbers", "phone"),
      iEmail = col("email"), iFull = col("full name"), iAddr = col("billing address", "address"), iAcct = col("account #", "account no."),
      i1099 = col("track 1099", "1099 tracking");
    const seen = new Set();
    const out = [];
    rows.slice(hi + 1).forEach((r) => {
      const name = clean(r[iName]);
      if (!name || /^total/i.test(name) || isRunDate(name) || seen.has(name.toLowerCase())) return;
      seen.add(name.toLowerCase());
      const company = iCo >= 0 ? clean(r[iCo]) : "";
      const v = { name };
      if (company && company.toLowerCase() !== name.toLowerCase()) v.company = company;
      const contact = iFull >= 0 ? contactName(r[iFull], name) : "";
      if (contact && !(company && contactName(contact, company) === "")) v.contact_name = contact;
      const email = iEmail >= 0 ? firstEmail(r[iEmail]) : "";
      if (email) v.email = email.toLowerCase();
      const phone = iPhone >= 0 ? tidyPhone(r[iPhone]) : "";
      if (phone) v.phone = phone;
      const addr = iAddr >= 0 ? tidyAddress(r[iAddr]) : "";
      if (addr) v.address = addr;
      if (iAcct >= 0 && clean(r[iAcct])) v.account_no = clean(r[iAcct]);
      if (i1099 >= 0 && clean(r[i1099])) v.track_1099 = /^(yes|y|true)$/i.test(clean(r[i1099]));
      out.push(v);
    });
    if (!out.length) throw new Error("No vendors found in that file.");
    return out;
  }

  // Clients that were first added under the contact's name (e.g. "Joel Broder") instead of the
  // QuickBooks customer name ("59 Evergreen"). Returns [{ id, full_name }] to rename before importing.
  function matchByContact(rows, clients) {
    const k = (s) => clean(s).replace(/\s+/g, " ").toLowerCase();
    const known = new Set();
    clients.forEach((c) => { known.add(k(c.name)); if (c.qb_name) known.add(k(c.qb_name)); });
    const inFile = new Set(rows.map((r) => k(r.full_name)));
    const free = clients.filter((c) => !inFile.has(k(c.name)) && !(c.qb_name && inFile.has(k(c.qb_name))));
    const used = new Set();
    const out = [];
    rows.forEach((r) => {
      if (!r.contact || known.has(k(r.full_name))) return;
      const c = free.find((x) => !used.has(x.id) && (k(x.name) === k(r.contact) || (x.qb_name && k(x.qb_name) === k(r.contact))));
      if (!c) return;
      used.add(c.id);
      out.push({ id: c.id, full_name: r.full_name });
    });
    return out;
  }

  const api = { parseCSV, readFileRows, parseCharge, parseMaterialsSheet, parseQuickBooksServices, parseQuickBooksCustomers, customerImportRows, parseQuickBooksVendors, tidyPhone, matchByContact };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Importers = api;
})(typeof window !== "undefined" ? window : globalThis);
