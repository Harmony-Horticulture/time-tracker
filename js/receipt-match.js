// =====================================================================
// Receipts: spotting likely duplicates. No screens here, so it can be
// tested on its own.
//
// Two receipts look like the same purchase when:
//   - they're the same photo or file (strong)
//   - same vendor and the same receipt or invoice number (strong)
//   - same vendor and amount, at most 3 days apart (likely)
//   - same amount on the same day and same card, vendor written differently (possible)
// A receipt can also overlap with materials logged on a time entry for the
// same client within a day, which might be the same purchase entered twice.
// =====================================================================
(function (root) {
  const DAY = 86400000;
  const toDate = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const daysApart = (a, b) => Math.round(Math.abs(toDate(a) - toDate(b)) / DAY);
  const cents = (n) => Math.round(Number(n) * 100);

  // "The Home Depot #6512" and "HOME DEPOT" both become "homedepot"
  function vendorKey(v) {
    return String(v || "")
      .toLowerCase()
      .replace(/#\s*\d+/g, " ")
      .replace(/\b(store|no\.?)\s*\d+\b/g, " ")
      .replace(/&/g, " and ")
      .replace(/\b(the|inc|llc|co|corp|company|ltd|of)\b/g, " ")
      .replace(/[^a-z0-9]+/g, "");
  }
  function sameVendor(a, b) {
    const x = vendorKey(a), y = vendorKey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const short = x.length < y.length ? x : y, long = x.length < y.length ? y : x;
    return short.length >= 4 && long.startsWith(short);
  }
  // "INV-0042" and "42" are the same number; letters only count when there are no digits
  const refKey = (r) => {
    const s = String(r || "").toLowerCase();
    const digits = s.replace(/[^0-9]/g, "").replace(/^0+/, "");
    return digits || s.replace(/[^a-z]/g, "");
  };

  // Why b looks like a again, or null. level: "strong", "likely" or "possible"
  function compare(a, b) {
    if (!a || !b || a.id === b.id) return null;
    if (a.photo_hash && b.photo_hash && a.photo_hash === b.photo_hash) return { level: "strong", reason: "Same photo or file" };
    const vend = sameVendor(a.vendor, b.vendor);
    const ra = refKey(a.ref_number), rb = refKey(b.ref_number);
    if (vend && ra && ra === rb) return { level: "strong", reason: `Same vendor and number (${String(a.ref_number).trim()})` };
    const sameAmount = cents(a.amount) === cents(b.amount);
    if (!sameAmount || !a.purchase_date || !b.purchase_date) return null;
    const d = daysApart(a.purchase_date, b.purchase_date);
    // Different receipt numbers from the same vendor are two real purchases
    if (vend && ra && rb && ra !== rb) return null;
    if (vend && d <= 3) return { level: "likely", reason: d === 0 ? "Same vendor and amount, same day" : `Same vendor and amount, ${d} day${d === 1 ? "" : "s"} apart` };
    if (!vend && d === 0 && a.card_last4 && a.card_last4 === b.card_last4) return { level: "possible", reason: "Same amount, same day, same card" };
    return null;
  }

  const LEVELS = { strong: 3, likely: 2, possible: 1 };

  // For the send-in screen: which already-sent receipts look like this new one
  function matchesFor(receipt, others) {
    return (others || [])
      .map((o) => { const m = compare(receipt, o); return m ? { other: o, ...m } : null; })
      .filter(Boolean)
      .sort((x, y) => LEVELS[y.level] - LEVELS[x.level]);
  }

  // For the review queue: every pair that looks like the same purchase,
  // leaving out pairs an admin already said are fine and anything set aside
  // as a duplicate.
  function findDuplicates(receipts) {
    const live = (receipts || []).filter((r) => r.status !== "duplicate");
    const pairs = [];
    const byId = {};
    // Bucket by amount so this stays quick with thousands of receipts
    const buckets = new Map();
    live.forEach((r) => {
      byId[r.id] = [];
      const k = cents(r.amount);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(r);
    });
    const cleared = (a, b) => (a.cleared_matches || []).includes(b.id) || (b.cleared_matches || []).includes(a.id);
    const seen = new Set();
    const add = (a, b, m) => {
      const key = a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id;
      if (seen.has(key) || cleared(a, b)) return;
      if (a.split_group && a.split_group === b.split_group) return; // parts of one split receipt
      seen.add(key);
      // The older one first, so "the newer one is the copy"
      const [first, second] = String(a.created_at || "") <= String(b.created_at || "") ? [a, b] : [b, a];
      const pair = { a: first, b: second, ...m };
      pairs.push(pair);
      byId[a.id].push({ other: b, ...m });
      byId[b.id].push({ other: a, ...m });
    };
    buckets.forEach((list) => {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const m = compare(list[i], list[j]); if (m) add(list[i], list[j], m); }
    });
    // Same photo or same number with a different amount (a typo) is still the same receipt
    const byHash = new Map(), byRef = new Map();
    live.forEach((r) => {
      if (r.photo_hash) { if (!byHash.has(r.photo_hash)) byHash.set(r.photo_hash, []); byHash.get(r.photo_hash).push(r); }
      const rk = refKey(r.ref_number);
      if (rk) { const k = vendorKey(r.vendor).slice(0, 4) + "|" + rk; if (!byRef.has(k)) byRef.set(k, []); byRef.get(k).push(r); }
    });
    [byHash, byRef].forEach((map) => map.forEach((list) => {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const m = compare(list[i], list[j]); if (m) add(list[i], list[j], m); }
    }));
    Object.values(byId).forEach((l) => l.sort((x, y) => LEVELS[y.level] - LEVELS[x.level]));
    pairs.sort((x, y) => LEVELS[y.level] - LEVELS[x.level] || String(y.b.purchase_date).localeCompare(String(x.b.purchase_date)));
    return { pairs, byId };
  }

  // Billable or estimated-job receipts where materials were also logged on a
  // time entry for the same client within a day: worth a look so the same
  // purchase isn't billed twice (once from the time entry, once from the receipt).
  function materialOverlaps(receipts, entries) {
    const out = {};
    const withMats = (entries || []).filter((e) => e.materials && e.materials.length);
    (receipts || []).forEach((r) => {
      if (r.status === "duplicate" || r.cost_type === "overhead" || !r.client_id) return;
      const hits = withMats.filter((e) => Number(e.client_id) === Number(r.client_id) && daysApart(e.entry_date, r.purchase_date) <= 1);
      if (hits.length) out[r.id] = hits.map((e) => ({
        entry_id: e.id, date: e.entry_date, person: e.person_name,
        materials: e.materials.map((m) => `${m.name} × ${m.quantity}${m.unit && m.unit !== "each" ? " " + m.unit : ""}`).join(", "),
      }));
    });
    return out;
  }

  // For the QuickBooks file: for each material on a time entry, the receipts
  // the same person sent in for the same client within 3 days, and whether
  // that material is owed back to them. Materials from the price list come
  // out of company stock; anything else needs a receipt to tell.
  function materialReimbursable(entries, receipts) {
    const live = (receipts || []).filter((r) => r.status !== "duplicate" && r.client_id);
    const out = {};
    (entries || []).forEach((e) => (e.materials || []).forEach((m, i) => {
      const near = live.filter((r) => r.user_id === e.user_id && Number(r.client_id) === Number(e.client_id) && r.purchase_date && daysApart(r.purchase_date, e.entry_date) <= 3);
      // "Bulbs (Home Depot receipt)" goes with the Home Depot receipt, not a nursery one the same day
      const nameKey = vendorKey(m.name);
      const named = near.filter((r) => { const v = vendorKey(r.vendor); return v.length >= 4 && nameKey.includes(v.slice(0, Math.min(v.length, 8))); });
      const found = named.length ? named : near;
      const sure = named.length > 0;
      let reimbursable;
      if (found.some((r) => r.reimbursable)) {
        const owed = found.filter((r) => r.reimbursable);
        reimbursable = (owed.every((r) => r.reimbursed_at) ? "Yes, already paid back" : "Yes") + (sure ? "" : " (check receipt)");
      } else if (found.length) reimbursable = sure ? "No, company card" : "Probably not, company card (check receipt)";
      else if (!m.is_new && m.material_id) reimbursable = "No, company stock";
      else reimbursable = "Not sure, no receipt sent in";
      out[(m.id != null ? m.id : e.id + ":" + i)] = { receipts: found, reimbursable };
    }));
    return out;
  }

  const api = { vendorKey, sameVendor, compare, matchesFor, findDuplicates, materialOverlaps, materialReimbursable };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ReceiptMatch = api;
})(typeof window !== "undefined" ? window : this);
