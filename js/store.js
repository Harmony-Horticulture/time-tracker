// =====================================================================
// Data layer. The rest of the app only talks to `Store`, which is either
// the live Supabase database or a demo copy kept in this browser.
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const LIVE = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);

  const ENTRY_SELECT =
    "*, client:clients(name,qb_name,one_off), " +
    "person:profiles!time_entries_user_id_fkey(full_name,qb_name,email), " +
    "service:service_types(name,qb_item,billable), materials:entry_materials(*)";

  function normalizeEntry(e) {
    return {
      id: e.id,
      user_id: e.user_id,
      person_name: e.person ? e.person.full_name || e.person.email : "",
      person_qb_name: e.person ? e.person.qb_name : null,
      person_email: e.person ? e.person.email : "",
      client_id: e.client_id,
      client_name: e.client ? e.client.name : "",
      client_qb_name: e.client ? e.client.qb_name : null,
      client_one_off: !!(e.client && e.client.one_off),
      property: e.property || "",
      entry_date: e.entry_date,
      hours: Number(e.hours),
      service_type_id: e.service_type_id,
      service_name: e.service ? e.service.name : "",
      service_qb_item: e.service ? e.service.qb_item : "",
      service_billable: e.service ? e.service.billable !== false : true,
      description: e.description,
      site_minimum: !!e.site_minimum,
      site_minimum_amount: e.site_minimum_amount == null ? (e.site_minimum ? 0 : null) : Number(e.site_minimum_amount),
      origination: !!e.origination,
      status: e.status,
      approved_at: e.approved_at,
      qb_exported_at: e.qb_exported_at,
      created_at: e.created_at,
      updated_at: e.updated_at,
      materials: (e.materials || [])
        .slice()
        .sort((a, b) => (a.id > b.id ? 1 : -1))
        .map((m) => ({
          id: m.id,
          material_id: m.material_id,
          name: m.name,
          quantity: Number(m.quantity),
          unit: m.unit || "",
          unit_price: m.unit_price == null ? null : Number(m.unit_price),
          is_new: !!m.is_new,
        })),
    };
  }

  function friendlyError(err) {
    if (!err) return "Something went wrong.";
    const msg = err.message || String(err);
    if (/hours_check/.test(msg)) return "Hours must be more than 0, at most 24, in 0.25 steps.";
    if (/description_check/.test(msg)) return "Please add a description (up to 500 characters).";
    if (/permission denied for (table|function|sequence|schema)/i.test(msg)) return "The database is blocking the app. In Supabase, run supabase/05_fix_access.sql in the SQL Editor (see docs/SETUP.md).";
    if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
    if (/Invalid login credentials/i.test(msg)) return "That email and password don't match.";
    if (/time_clock_one_open/.test(msg)) return "You're already clocked in.";
    if (/time_clock_order/.test(msg)) return "Clock out has to be after clock in.";
    if (/time_clock_length/.test(msg)) return "One stretch can't be longer than 24 hours.";
    if (/mileage_paid/.test(msg)) return "This trip has already been paid, so it can't be changed. Ask Krista or Kasey if something is wrong.";
    if (/miles_check|mileage_miles_check/.test(msg)) return "Miles must be more than 0 and at most 1,000.";
    if (/duplicate key/i.test(msg)) return "That name is already on the list.";
    if (/does not exist|schema cache|PGRST20/i.test(msg)) return "The database isn't set up yet. Run supabase/01_schema.sql and 02_seed.sql in the Supabase SQL Editor (see docs/SETUP.md).";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the database. Check your internet connection and try again.";
    return msg;
  }

  const numOrNull = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));

  // ---------- mileage ----------
  const TRIP_SELECT = "*, client:clients(name), person:profiles!mileage_user_id_fkey(full_name,email)";
  // Miles actually paid for: a round trip counts twice
  const tripMiles = (t) => Number(t.miles || 0) * (t.round_trip ? 2 : 1);
  function normalizeTrip(t, currentRate) {
    const rate = t.rate == null ? currentRate : Number(t.rate);
    const total = tripMiles(t);
    return {
      ...t, client: undefined, person: undefined,
      miles: Number(t.miles), rate: rate == null ? null : Number(rate),
      total_miles: total, amount: rate == null ? null : Math.round(total * rate * 100) / 100,
      client_name: (t.client && t.client.name) || "",
      where: (t.client && t.client.name) || t.place || "",
      person_name: (t.person && (t.person.full_name || t.person.email)) || "",
    };
  }
  function validateTrip(t) {
    const m = Number(t.miles);
    if (!t.trip_date) throw new Error("Pick the date of the trip.");
    if (!t.client_id && !(t.place || "").trim()) throw new Error("Say where you went.");
    if (!(m > 0 && m <= 1000)) throw new Error("Miles must be more than 0 and at most 1,000.");
    if ((t.note || "").length > 300) throw new Error("Keep the note under 300 characters.");
  }
  const tripRow = (t) => ({ trip_date: t.trip_date, client_id: t.client_id || null, place: t.client_id ? null : (t.place || "").trim() || null,
    miles: Math.round(Number(t.miles) * 10) / 10, round_trip: !!t.round_trip, note: (t.note || "").trim() || null });

  // ---------- receipts and bills ----------
  const RECEIPT_SELECT = "*, client:clients(name,qb_name,one_off), person:profiles!receipts_user_id_fkey(full_name,email)";
  function normalizeReceipt(r) {
    return {
      ...r,
      client: undefined, person: undefined,
      amount: Number(r.amount),
      client_id: r.client_id == null ? null : Number(r.client_id),
      client_name: r.client ? r.client.name : "",
      client_qb_name: r.client ? r.client.qb_name : null,
      person_name: r.person ? r.person.full_name || r.person.email : "",
      person_email: r.person ? r.person.email : "",
      cleared_matches: r.cleared_matches || [],
      split_total: r.split_total == null ? null : Number(r.split_total),
    };
  }
  // Only the columns people fill in; who sent it and its status are set by the database rules
  const RECEIPT_FIELDS = ["kind", "vendor", "amount", "purchase_date", "due_date", "paid_with", "card_name", "card_last4", "reimbursable", "ref_number", "cost_type", "client_id", "property", "notes", "photo_path", "photo_name", "photo_type", "photo_hash", "split_group", "split_total", "invoice_note"];
  const ADMIN_RECEIPT_FIELDS = ["status", "qb_entered_at", "billed_at", "reimbursed_at", "duplicate_of", "cleared_matches", "admin_note", "user_id"];
  function receiptRow(r, admin) {
    const row = {};
    RECEIPT_FIELDS.concat(admin ? ADMIN_RECEIPT_FIELDS : []).forEach((k) => { if (r[k] !== undefined) row[k] = r[k] === "" ? null : r[k]; });
    if (row.vendor) row.vendor = String(row.vendor).trim();
    if (row.amount != null) row.amount = Number(row.amount);
    if (row.client_id != null) row.client_id = Number(row.client_id);
    if (row.cost_type === "overhead") { row.client_id = null; }
    if (row.paid_with && row.paid_with !== "card") { row.card_last4 = null; row.card_name = null; }
    if (row.reimbursable !== undefined) row.reimbursable = !!row.reimbursable;
    if (row.split_total != null) row.split_total = Number(row.split_total);
    return row;
  }
  function validateReceipt(r) {
    if (!String(r.vendor || "").trim()) throw new Error("Add the vendor.");
    if (!(Number(r.amount) !== 0 && !isNaN(Number(r.amount)))) throw new Error("Add the amount.");
    if (!r.purchase_date) throw new Error("Pick the date.");
    if (!r.cost_type) throw new Error("Choose a client or Field/Office Supplies.");
    if (r.cost_type !== "overhead" && !r.client_id) throw new Error("Choose the client.");
    if (!String(r.notes || "").trim()) throw new Error("Add the reason for the purchase.");
    if (r.card_last4 && !/^\d{4}$/.test(r.card_last4)) throw new Error("Card: use the last 4 digits.");
  }
  const fileExt = (file) => { const m = /\.([a-z0-9]+)$/i.exec(file.name || ""); return m ? m[1].toLowerCase() : file.type === "application/pdf" ? "pdf" : "jpg"; };
  // Contact details shared by clients (also used by the Report Builder)
  function clientRow(c) {
    const t = (v) => ((v || "").trim() || null);
    return {
      name: c.name, qb_name: c.qb_name || null, properties: c.properties || [], one_off: !!c.one_off, active: c.active !== false,
      contact_name: t(c.contact_name), contact_email: t(c.contact_email) && t(c.contact_email).toLowerCase(), phone: t(c.phone),
      bill_address: t(c.bill_address), ship_address: t(c.ship_address),
    };
  }
  function vendorRow(v) {
    const t = (x) => ((x || "").trim() || null);
    return {
      name: v.name.trim(), company: t(v.company), contact_name: t(v.contact_name), email: t(v.email) && t(v.email).toLowerCase(),
      phone: t(v.phone), address: t(v.address), account_no: t(v.account_no), track_1099: !!v.track_1099, notes: t(v.notes), active: v.active !== false,
    };
  }
  function materialRow(m) {
    return {
      name: m.name, unit: m.unit || "each", price: numOrNull(m.price), cost: numOrNull(m.cost),
      store: m.store || null, unit_size: m.unit_size || null, client_charge: m.client_charge || null, active: m.active !== false,
    };
  }
  function serviceRow(s) {
    return {
      name: s.name, help_text: s.help_text || null, qb_item: s.qb_item, category: s.category || null,
      for_person: s.for_person || null, rate: numOrNull(s.rate), billable: s.billable !== false,
      sort_order: Number(s.sort_order) || 0, active: s.active !== false,
    };
  }

  // -------------------------------------------------------------------
  // Live (Supabase)
  // -------------------------------------------------------------------
  function makeLiveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    let recovery = false;

    async function check(res) {
      if (res.error) throw new Error(friendlyError(res.error));
      return res.data;
    }

    async function fetchAll(buildQuery) {
      const size = 1000;
      let from = 0;
      let out = [];
      for (;;) {
        const data = await check(await buildQuery().range(from, from + size - 1));
        out = out.concat(data);
        if (data.length < size) return out;
        from += size;
      }
    }

    const redirectTo = () => window.location.origin + window.location.pathname;

    async function adminUsers(body) {
      const { data, error } = await sb.functions.invoke("admin-users", { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ }
        if (/Failed to send a request|not found|404/i.test(msg)) msg = "The admin-users function isn't set up in Supabase yet (see docs/SETUP.md).";
        throw new Error(msg);
      }
      if (data && data.error) throw new Error(data.error);
      return data;
    }

    return {
      mode: "live",
      onAuthChange(cb) {
        sb.auth.onAuthStateChange((event) => {
          if (event === "PASSWORD_RECOVERY") recovery = true;
          // Run outside the auth callback (Supabase recommends not awaiting inside it)
          setTimeout(() => cb(event), 0);
        });
      },
      async getCurrentProfile() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        const user = data.session.user;
        const profile = await check(
          await sb.from("profiles").select("*").eq("id", user.id).maybeSingle()
        );
        if (!profile) return null;
        profile.needs_password = recovery || !(user.user_metadata && user.user_metadata.password_set);
        return profile;
      },
      async signIn(email, password) {
        await check(await sb.auth.signInWithPassword({ email: email.trim(), password }));
      },
      async signOut() {
        await sb.auth.signOut();
      },
      async sendPasswordReset(email) {
        await check(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo() }));
      },
      async setPassword(password) {
        await check(await sb.auth.updateUser({ password, data: { password_set: true } }));
        recovery = false;
      },
      async loadLists() {
        const [clients, materials, serviceTypes, vendors] = await Promise.all([
          fetchAll(() => sb.from("clients").select("*").order("name")),
          fetchAll(() => sb.from("materials").select("*").order("name")),
          check(await sb.from("service_types").select("*").order("sort_order").order("name")),
          // Vendors arrived with supabase/13; an app on an older database just shows none
          fetchAll(() => sb.from("vendors").select("*").order("name")).catch(() => []),
        ]);
        return { clients, materials, serviceTypes, vendors };
      },
      async listProfiles() {
        return check(await sb.from("profiles").select("*").order("full_name"));
      },
      // Latest QuickBooks A/P Aging Detail the dashboard loaded (open bills). Empty if there isn't one.
      async latestOpenBills() {
        try {
          const rows = await check(await sb.from("finance_snapshots").select("as_of, data").eq("kind", "ap_detail").order("as_of", { ascending: false }).limit(1));
          return rows.length ? { asOf: rows[0].as_of, items: (rows[0].data && rows[0].data.items) || [] } : null;
        } catch (e) { return null; }
      },
      async listInvitations() {
        return check(await sb.from("invitations").select("*").is("accepted_at", null).order("invited_at"));
      },
      async listEntries(f = {}) {
        const rows = await fetchAll(() => {
          let q = sb.from("time_entries").select(ENTRY_SELECT);
          if (f.userId) q = q.eq("user_id", f.userId);
          if (f.userIds && f.userIds.length) q = q.in("user_id", f.userIds);
          if (f.clientId) q = q.eq("client_id", f.clientId);
          if (f.from) q = q.gte("entry_date", f.from);
          if (f.to) q = q.lte("entry_date", f.to);
          if (f.status) q = q.eq("status", f.status);
          if (f.notExported) q = q.is("qb_exported_at", null);
          if (f.exported) q = q.not("qb_exported_at", "is", null);
          if (f.since) q = q.gte("entry_date", f.since);
          return q.order("entry_date", { ascending: false }).order("created_at", { ascending: false });
        });
        return rows.map(normalizeEntry);
      },
      async saveEntry(entry, materials) {
        return check(await sb.rpc("save_entry", { p_entry: entry, p_materials: materials }));
      },
      async deleteEntry(id) {
        const data = await check(await sb.from("time_entries").delete().eq("id", id).select("id"));
        if (!data.length) throw new Error("Locked for billing, contact an admin");
      },
      // Lets people change entries again and puts them back in the next QuickBooks file
      async unlock(ids) {
        await check(await sb.from("time_entries").update({ status: "pending", qb_exported_at: null, qb_exported_by: null }).in("id", ids));
      },
      async markExported(ids) {
        const { data } = await sb.auth.getUser();
        await check(
          await sb
            .from("time_entries")
            .update({ qb_exported_at: new Date().toISOString(), qb_exported_by: data.user.id, status: "approved" }) // locked once billed
            .in("id", ids)
        );
      },
      async invite({ email, full_name, role }) {
        email = email.trim().toLowerCase();
        const { data } = await sb.auth.getUser();
        await check(
          await sb
            .from("invitations")
            .upsert({ email, full_name, role, invited_by: data.user.id, invited_at: new Date().toISOString() })
        );
        // Sends the invitation email with a sign-in link
        await check(
          await sb.auth.signInWithOtp({
            email,
            options: { shouldCreateUser: true, emailRedirectTo: redirectTo(), data: { full_name } },
          })
        );
      },
      async updateProfile(id, patch) {
        await check(await sb.from("profiles").update(patch).eq("id", id));
      },
      // Admin only: who has access, with last sign-in (supabase/functions/admin-users)
      async listAccess() {
        return (await adminUsers({ action: "list" })).people;
      },
      // Admin only: new temporary password, returned once and never stored
      async resetPassword(userId) {
        return adminUsers({ action: "reset_password", user_id: userId });
      },
      async saveClient(c) {
        const row = clientRow(c);
        if (c.id) await check(await sb.from("clients").update(row).eq("id", c.id));
        else await check(await sb.from("clients").insert(row));
      },
      async saveVendor(v) {
        const row = { ...vendorRow(v), updated_at: new Date().toISOString() };
        if (v.id) await check(await sb.from("vendors").update(row).eq("id", v.id));
        else await check(await sb.from("vendors").insert(row));
      },
      async importVendors(rows, turnOff) {
        return check(await sb.rpc("import_vendors", { p_rows: rows, p_turn_off_missing: !!turnOff }));
      },
      async saveMaterial(m) {
        const row = materialRow(m);
        if (m.id) {
          await check(await sb.from("materials").update(row).eq("id", m.id));
          return m.id;
        }
        const data = await check(await sb.from("materials").insert(row).select("id").single());
        return data.id;
      },
      async saveServiceType(s) {
        const row = serviceRow(s);
        if (s.id) await check(await sb.from("service_types").update(row).eq("id", s.id));
        else await check(await sb.from("service_types").insert(row));
      },
      async importClients(rows, turnOff, replaceContacts) {
        const existing = await check(await sb.from("clients").select("id, name, qb_name"));
        for (const m of Importers.matchByContact(rows, existing)) {
          await check(await sb.from("clients").update({ name: m.full_name, qb_name: m.full_name }).eq("id", m.id));
        }
        // The internal "Admin - Name" clients aren't in QuickBooks; import_clients leaves them on
        return check(await sb.rpc("import_clients", { p_rows: Importers.customerImportRows(rows), p_turn_off_missing: !!turnOff, p_replace_contacts: !!replaceContacts }));
      },
      async importMaterials(rows, turnOff) {
        return check(await sb.rpc("import_materials", { p_rows: rows, p_turn_off_missing: !!turnOff }));
      },
      async importServices(rows, turnOff) {
        return check(await sb.rpc("import_services", { p_rows: rows, p_turn_off_missing: !!turnOff }));
      },
      async listNewMaterials() {
        const rows = await check(
          await sb
            .from("entry_materials")
            .select("*, entry:time_entries(entry_date, client:clients(name), person:profiles!time_entries_user_id_fkey(full_name))")
            .eq("is_new", true)
            .order("created_at", { ascending: false })
        );
        return rows.map((r) => ({
          id: r.id,
          name: r.name,
          quantity: Number(r.quantity),
          unit: r.unit,
          entry_date: r.entry && r.entry.entry_date,
          client_name: r.entry && r.entry.client ? r.entry.client.name : "",
          person_name: r.entry && r.entry.person ? r.entry.person.full_name : "",
        }));
      },
      async resolveNewMaterial(entryMaterialId, materialId) {
        await check(
          await sb.from("entry_materials").update({ is_new: false, material_id: materialId || null }).eq("id", entryMaterialId)
        );
      },
      async entryHistory(id) {
        const rows = await check(
          await sb.from("entry_history").select("*").eq("entry_id", id).order("changed_at")
        );
        return rows;
      },

      // ---------- receipts and bills ----------
      async listReceipts(f = {}) {
        const rows = await fetchAll(() => {
          let q = sb.from("receipts").select(RECEIPT_SELECT);
          if (f.userId) q = q.eq("user_id", f.userId);
          if (f.clientId) q = q.eq("client_id", f.clientId);
          if (f.from) q = q.gte("purchase_date", f.from);
          if (f.to) q = q.lte("purchase_date", f.to);
          if (f.status) q = q.eq("status", f.status);
          return q.order("purchase_date", { ascending: false }).order("created_at", { ascending: false });
        });
        return rows.map(normalizeReceipt);
      },
      // Receipts anyone has sent in that might be this one (see supabase/07_receipts.sql)
      async receiptCandidates({ amount, purchase_date, ref_number, photo_hash, excludeId }) {
        return check(await sb.rpc("receipt_candidates", {
          p_amount: Number(amount), p_date: purchase_date, p_ref: ref_number || null, p_hash: photo_hash || null, p_exclude: excludeId || null,
        }));
      },
      async uploadReceiptFile(file) {
        const { data } = await sb.auth.getUser();
        const path = `${data.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fileExt(file)}`;
        await check(await sb.storage.from("receipts").upload(path, file, { contentType: file.type || undefined, upsert: false }));
        return path;
      },
      async receiptFileUrl(path) {
        if (!path) return null;
        const data = await check(await sb.storage.from("receipts").createSignedUrl(path, 600));
        return data.signedUrl;
      },
      // Many at once, for thumbnails: { path: url }
      async receiptFileUrls(paths) {
        const out = {};
        const list = Array.from(new Set(paths.filter(Boolean)));
        for (let i = 0; i < list.length; i += 100) {
          const data = await check(await sb.storage.from("receipts").createSignedUrls(list.slice(i, i + 100), 600));
          data.forEach((d) => { if (d.signedUrl) out[d.path] = d.signedUrl; });
        }
        return out;
      },
      async saveReceipt(r, admin) {
        validateReceipt(r);
        const row = receiptRow(r, admin);
        if (r.id) {
          const data = await check(await sb.from("receipts").update(row).eq("id", r.id).select("id"));
          if (!data.length) throw new Error("Already entered in QuickBooks, contact an admin");
          return r.id;
        }
        const data = await check(await sb.from("receipts").insert(row).select("id").single());
        return data.id;
      },
      async updateReceipts(ids, patch) {
        await check(await sb.from("receipts").update(receiptRow(patch, true)).in("id", ids));
      },
      // A split receipt is deleted as a whole unless onlyThis is set (used when a part is taken out while editing)
      async deleteReceipt(r, onlyThis) {
        let q = sb.from("receipts").delete();
        q = r.split_group && !onlyThis ? q.eq("split_group", r.split_group) : q.eq("id", r.id);
        const data = await check(await q.select("id"));
        if (!data.length) throw new Error("Already entered in QuickBooks, contact an admin");
        if (r.photo_path) {
          const left = await check(await sb.from("receipts").select("id").eq("photo_path", r.photo_path).limit(1));
          if (!left.length) await sb.storage.from("receipts").remove([r.photo_path]);
        }
      },
      async listSplit(group) {
        return (await check(await sb.from("receipts").select(RECEIPT_SELECT).eq("split_group", group).order("created_at"))).map(normalizeReceipt);
      },
      async receiptHistory(id) {
        return check(await sb.from("receipt_history").select("*").eq("receipt_id", id).order("changed_at"));
      },
      async receiptSettings() {
        const row = await check(await sb.from("receipt_settings").select("*").eq("id", 1).maybeSingle());
        return row || { notify_to: [], digest_on: true, notify_each: false, cards: [] };
      },
      async saveReceiptSettings(s) {
        await check(await sb.from("receipt_settings").update({ notify_to: s.notify_to, digest_on: !!s.digest_on, notify_each: !!s.notify_each, cards: s.cards, updated_at: new Date().toISOString() }).eq("id", 1));
      },
      // The company cards to pick from (everyone can see these)
      async receiptCards() {
        try { return (await check(await sb.rpc("receipt_cards"))) || []; } catch (e) { return []; }
      },
      // Emails the new receipt or bill to the people on the Receipts settings (supabase/functions/receipt-notify)
      async notifyReceipt(id, warnings) {
        const { data, error } = await sb.functions.invoke("receipt-notify", { body: { receipt_id: id, warnings: warnings || [], app_url: redirectTo() } });
        if (error) {
          let msg = error.message;
          try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ }
          if (/Failed to send a request|not found|404/i.test(msg)) msg = "The receipt-notify function isn't set up in Supabase yet (see docs/SETUP.md).";
          throw new Error(msg);
        }
        if (data && data.error) throw new Error(data.error);
        return data;
      },

      // ---------- mileage (supabase/10_mileage.sql) ----------
      async mileageRate() {
        const row = await check(await sb.from("mileage_settings").select("rate").eq("id", 1).maybeSingle());
        return row && row.rate != null ? Number(row.rate) : null;
      },
      async saveMileageRate(rate) {
        await check(await sb.from("mileage_settings").update({ rate: numOrNull(rate), updated_at: new Date().toISOString() }).eq("id", 1));
      },
      async listTrips(f = {}) {
        const rate = await this.mileageRate().catch(() => null);
        let q = sb.from("mileage").select(TRIP_SELECT).order("trip_date", { ascending: false }).order("created_at", { ascending: false });
        if (f.userId) q = q.eq("user_id", f.userId);
        if (f.from) q = q.gte("trip_date", f.from);
        if (f.to) q = q.lte("trip_date", f.to);
        if (f.paid === "paid") q = q.not("paid_at", "is", null);
        if (f.paid === "unpaid") q = q.is("paid_at", null);
        return (await check(await q.limit(2000))).map((t) => normalizeTrip(t, rate));
      },
      async saveTrip(t) {
        validateTrip(t);
        const row = tripRow(t);
        if (t.id) { await check(await sb.from("mileage").update(row).eq("id", t.id)); return t.id; }
        const data = await check(await sb.from("mileage").insert(row).select("id").single());
        return data.id;
      },
      async deleteTrip(id) {
        const data = await check(await sb.from("mileage").delete().eq("id", id).select("id"));
        if (!data || !data.length) throw new Error("This trip has already been paid, so it can't be deleted.");
      },
      async markTripsPaid(ids, paid) {
        const user = (await sb.auth.getUser()).data.user;
        await check(await sb.from("mileage").update(paid ? { paid_at: new Date().toISOString(), paid_by: user && user.id } : { paid_at: null, paid_by: null }).in("id", ids));
      },

      // ---------- clock in and out ----------
      async listClock(f = {}) {
        let q = sb.from("time_clock").select("*").order("clock_in", { ascending: false });
        if (f.userId) q = q.eq("user_id", f.userId);
        if (f.from) q = q.gte("clock_in", f.from);
        if (f.to) q = q.lt("clock_in", f.to);
        return check(await q.limit(500));
      },
      async openClock(userId) {
        return check(await sb.from("time_clock").select("*").eq("user_id", userId).is("clock_out", null).maybeSingle());
      },
      async clockIn(userId) {
        return check(await sb.from("time_clock").insert({ user_id: userId }).select().single());
      },
      async saveClock(row) {
        const patch = { clock_in: row.clock_in, clock_out: row.clock_out || null, note: row.note || null };
        if (row.auto_closed !== undefined) patch.auto_closed = !!row.auto_closed;
        if (row.id) return check(await sb.from("time_clock").update(patch).eq("id", row.id).select().single());
        return check(await sb.from("time_clock").insert({ ...patch, user_id: row.user_id }).select().single());
      },
      async deleteClock(id) {
        await check(await sb.from("time_clock").delete().eq("id", id));
      },
      // Clocked time saved as entries (addHours), or set aside as not work time (skipped)
      // Forgotten clocks (supabase/16_auto_clock_out.sql): stop any of mine running past the limit
      async closeForgottenClocks() {
        const { data, error } = await sb.rpc("close_forgotten_clocks");
        if (error) return 0; // not set up yet: nothing to do
        return data || 0;
      },
      async clockMaxHours() {
        const { data, error } = await sb.from("clock_settings").select("max_hours").eq("id", 1).maybeSingle();
        return error || !data ? null : Number(data.max_hours);
      },
      async saveClockMaxHours(h) {
        await check(await sb.from("clock_settings").update({ max_hours: h, updated_at: new Date().toISOString() }).eq("id", 1));
      },
      async markClockLogged(id, { addHours = 0, skipped } = {}) {
        const cur = check(await sb.from("time_clock").select("logged_hours, skipped").eq("id", id).single());
        const patch = { logged_hours: Math.round((Number(cur.logged_hours || 0) + Number(addHours || 0)) * 100) / 100 };
        if (skipped !== undefined) patch.skipped = !!skipped;
        return check(await sb.from("time_clock").update(patch).eq("id", id).select().single());
      },
    };
  }

  // -------------------------------------------------------------------
  // Demo (this browser only)
  // -------------------------------------------------------------------
  function makeDemoStore() {
    const KEY = "hh_time_demo_v3";
    const SESSION = "hh_time_demo_session";
    const listeners = [];
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
    const pad = (n) => String(n).padStart(2, "0");
    const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    function seed() {
      const base = window.HH_DEMO_DATA || { clients: [], materials: [] };
      const people = [
        { id: "u-krista", email: "krista@example.com", full_name: "Krista", role: "admin", qb_name: "Krista", active: true, clock_on: true, combine_same_day: true },
        { id: "u-kasey", email: "kasey@example.com", full_name: "Kasey Harman", role: "admin", qb_name: "Kasey Harman", active: true, combine_same_day: true },
        { id: "u-robbie", email: "robbie@example.com", full_name: "Robbie Stephens", role: "consultant", qb_name: "Robbie Stephens", active: true, combine_same_day: true },
        { id: "u-kristen", email: "kristen@example.com", full_name: "Kristen Battafarano", role: "consultant", qb_name: "Kristen Battafarano", active: false, combine_same_day: true },
        { id: "u-stephanie", email: "stephanie@example.com", full_name: "Stephanie Lara", role: "technician", qb_name: "Stephanie Lara", active: true, combine_same_day: true },
      ];
      const serviceTypes = (base.serviceTypes || []).map((x) => ({ ...x }));
      const svc = (name) => { const f = serviceTypes.find((x) => x.name === name); return f ? f.id : null; };
      const samples = [
        ["u-robbie", 1, 1.5, svc("Horticultural Consulting; Site Inspection Robbie Stephens"), "Inspection and report"],
        ["u-robbie", 3, 3, svc("Horticultural Consulting; Robbie Stephens ORG"), "Rose pruning"],
        ["u-robbie", 8, 1, svc("Horticultural Consulting Robbie Stephens"), "Meeting with crew on site"],
        ["u-kristen", 12, 2, svc("Horticultural Consulting; Site Inspection Kristen Battafarano"), "Irrigation check and report"],
        ["u-stephanie", 20, 1.25, svc("Horticultural Technician"), "Fertilization and tank fill"],
        ["u-robbie", 25, 0.5, svc("Horticultural Consulting; Robbie Stephens ORG"), "Controller set"],
      ];
      const today = new Date();
      const entries = samples.map(([user, client, hours, svc, desc], i) => {
        const d = new Date(today);
        d.setDate(d.getDate() - (i % 4) - 1);
        return {
          id: uid(), user_id: user, client_id: base.clients[client] ? base.clients[client].id : 1,
          property: "", entry_date: iso(d), hours, service_type_id: svc, description: desc,
          site_minimum: false, origination: false, status: i < 2 ? "approved" : "pending",
          approved_at: i < 2 ? new Date().toISOString() : null, qb_exported_at: i < 2 ? new Date().toISOString() : null,
          created_at: new Date(Date.now() - i * 1000).toISOString(),
          materials: i === 1 && base.materials[3] ? [{ id: 1, material_id: base.materials[3].id, name: base.materials[3].name, quantity: 2, unit: base.materials[3].unit, unit_price: base.materials[3].price, is_new: false }] : [],
        };
      });
      const out = { people, invitations: [], clients: JSON.parse(JSON.stringify(base.clients)), materials: JSON.parse(JSON.stringify(base.materials)), serviceTypes, entries, history: [], nextId: 1000 };
      return Object.assign(out, seedReceipts(out));
    }

    // A few sample receipts, including one sent in twice, so the review queue has something to show
    function seedReceipts(d) {
      const day = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return iso(x); };
      const c = (i) => (d.clients[i] ? d.clients[i].id : null);
      const at = (n) => new Date(Date.now() - n * 3600000).toISOString();
      const base = { kind: "receipt", due_date: null, ref_number: null, property: null, notes: null, card_name: null, reimbursable: false, reimbursed_at: null, reimbursed_by: null, photo_path: null, photo_name: null, photo_type: null, photo_hash: null,
        status: "to_review", qb_entered_at: null, qb_entered_by: null, billed_at: null, billed_by: null, duplicate_of: null, cleared_matches: [], admin_note: null };
      const receipts = [
        { ...base, id: uid(), user_id: "u-robbie", vendor: "The Home Depot #6512", amount: 84.12, purchase_date: day(3), paid_with: "card", card_name: "Stephanie's card", card_last4: "1356", cost_type: "billable", client_id: c(3), notes: "Mulch and stakes for the front beds", created_at: at(70), updated_at: at(70) },
        { ...base, id: uid(), user_id: "u-stephanie", vendor: "Home Depot", amount: 84.12, purchase_date: day(2), paid_with: "card", card_name: "Stephanie's card", card_last4: "1356", cost_type: "billable", client_id: c(3), notes: "Mulch", created_at: at(40), updated_at: at(40) },
        { ...base, id: uid(), user_id: "u-robbie", vendor: "Armstrong Garden Centers", amount: 212.40, purchase_date: day(6), paid_with: "card", card_name: "Kasey's card", card_last4: null, ref_number: "40418", cost_type: "estimated", client_id: c(1), notes: "Fall annuals, inclusive bed bid", status: "entered", qb_entered_at: day(4), qb_entered_by: "u-kasey", created_at: at(140), updated_at: at(96) },
        { ...base, id: uid(), user_id: "u-stephanie", vendor: "Ace Hardware", amount: 61.35, purchase_date: day(1), paid_with: "personal", card_last4: null, reimbursable: true, cost_type: "overhead", client_id: null, notes: "Pruning saw blades and gloves", created_at: at(20), updated_at: at(20) },
        { ...base, id: uid(), user_id: "u-kasey", kind: "bill", vendor: "American Tree and Plant Solutions", amount: 450, purchase_date: day(5), due_date: day(-25), paid_with: "account", card_last4: null, ref_number: "1159", cost_type: "billable", client_id: c(8), notes: "Deep root feeding", created_at: at(110), updated_at: at(110) },
      ];
      return { receipts, receiptFiles: {}, receiptHistory: [], receiptSettings: { notify_to: ["krista@example.com"], digest_on: true, notify_each: false, cards: [{ name: "Stephanie's card", last4: "1356" }, { name: "Kasey's card", last4: "" }] } };
    }

    let db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db) db = seed();
    if (!db.receipts || !(db.receiptSettings && db.receiptSettings.cards)) Object.assign(db, seedReceipts(db)); // demo data saved before receipts (or cards) existed
    // Same as supabase/09_admin_time.sql: an "Admin - Name" client per person, and the two Admin services
    db.people.forEach((p) => { const n = "Admin - " + p.full_name; if (p.full_name && !db.clients.some((c) => c.name === n)) db.clients.push({ id: ++db.nextId, name: n, qb_name: null, properties: [], one_off: false, active: true }); });
    [["Admin - Harmony", "Office and admin work for Harmony itself"], ["Admin - Client", "Admin work for a client: calls, emails, scheduling, paperwork"]].forEach(([name, help], i) => {
      if (!db.serviceTypes.some((s) => s.name === name)) db.serviceTypes.push({ id: ++db.nextId, name, help_text: help, qb_item: "Admin", billable: false, sort_order: 900 + i, active: true, for_person: "", rate: null });
    });
    if (!db.trips) { // a few sample trips so the Mileage page has something to show
      const day = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return iso(x); };
      const c = (i) => (db.clients[i] ? db.clients[i].id : null);
      const t = (user, n, client, place, miles, rt, note) => ({ id: uid(), user_id: user, trip_date: day(n), client_id: client, place, miles, round_trip: rt, note, rate: 0.725, paid_at: null, paid_by: null, created_at: new Date(Date.now() - n * 86400000).toISOString() });
      db.trips = [
        t("u-robbie", 1, c(3), null, 14.2, true, null),
        t("u-robbie", 3, null, "Armstrong Garden Centers", 8.5, false, "Picked up annuals"),
        t("u-stephanie", 2, c(1), null, 22, true, null),
        t("u-stephanie", 5, c(8), null, 11.4, false, "Straight from the last job"),
      ];
    }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ } };
    save();
    const nextId = () => ++db.nextId;
    let currentId = null;
    try { currentId = localStorage.getItem(SESSION); } catch (e) { /* ignore */ }
    const me = () => db.people.find((p) => p.id === currentId) || null;
    const isAdmin = () => !!(me() && me().role === "admin");
    const notify = (ev) => listeners.forEach((cb) => setTimeout(() => cb(ev), 0));

    function hydrate(e) {
      const c = db.clients.find((x) => x.id === e.client_id) || {};
      const p = db.people.find((x) => x.id === e.user_id) || {};
      const s = db.serviceTypes.find((x) => x.id === e.service_type_id);
      return normalizeEntry({ ...e, client: c, person: p, service: s || null });
    }
    function hydrateReceipt(r) {
      return normalizeReceipt({ ...r, client: db.clients.find((c) => c.id === r.client_id) || null, person: db.people.find((p) => p.id === r.user_id) || null });
    }
    // Same rules the database applies (supabase/07_receipts.sql)
    function receiptRules(x, old) {
      const td = iso(new Date());
      if (x.status === "entered" && !x.qb_entered_at) x.qb_entered_at = td;
      if (x.status === "entered" && (!old || !old.qb_entered_at)) x.qb_entered_by = currentId;
      if (x.status !== "entered") { x.qb_entered_at = null; x.qb_entered_by = null; }
      if (x.billed_at && (!old || !old.billed_at)) x.billed_by = currentId;
      if (!x.billed_at) x.billed_by = null;
      if (x.reimbursed_at && (!old || !old.reimbursed_at)) x.reimbursed_by = currentId;
      if (!x.reimbursed_at) x.reimbursed_by = null;
      if (x.status !== "duplicate") x.duplicate_of = null;
      if (x.cost_type === "overhead") x.client_id = null;
      // Same as supabase/11_receipt_splits.sql: the parts of a split receipt share their QuickBooks status
      if (x.split_group && old && old.status !== x.status) db.receipts.forEach((y) => {
        if (y.split_group !== x.split_group || y.id === x.id) return;
        y.status = x.status; y.qb_entered_at = x.status === "entered" ? y.qb_entered_at || x.qb_entered_at : null; y.qb_entered_by = x.status === "entered" ? x.qb_entered_by : null;
        y.duplicate_of = x.status === "duplicate" ? x.duplicate_of : null;
      });
    }
    function logReceipt(id, action, oldData, newData) {
      db.receiptHistory.push({ id: nextId(), receipt_id: id, changed_by: currentId, changed_at: new Date().toISOString(), action, old_data: oldData, new_data: newData ? JSON.parse(JSON.stringify(newData)) : null });
    }
    function validate(entry) {
      const h = Number(entry.hours);
      if (!(h > 0 && h <= 24) || Math.round(h * 4) !== h * 4) throw new Error(friendlyError({ message: "hours_check" }));
      const d = (entry.description || "").trim();
      if (!d || d.length > 500) throw new Error(friendlyError({ message: "description_check" }));
      if (!entry.client_id) throw new Error("Please choose a client.");
    }
    function log(id, action, oldData, newData) {
      db.history.push({ id: nextId(), entry_id: id, changed_by: currentId, changed_at: new Date().toISOString(), action, old_data: oldData, new_data: newData });
    }

    return {
      mode: "demo",
      demoPeople: () => db.people.filter((p) => p.active),
      onAuthChange(cb) { listeners.push(cb); },
      async getCurrentProfile() {
        const p = me();
        return p && p.active ? { ...p, needs_password: false } : null;
      },
      async signInAs(id) {
        currentId = id;
        const who = db.people.find((x) => x.id === id);
        if (who) { who.last_sign_in_at = new Date().toISOString(); who.needs_password = false; who.temp_password_set_at = null; save(); }
        try { localStorage.setItem(SESSION, id); } catch (e) { /* ignore */ }
        notify("SIGNED_IN");
      },
      async signIn(email) {
        const p = db.people.find((x) => x.email.toLowerCase() === String(email).trim().toLowerCase());
        if (!p) throw new Error(friendlyError({ message: "Invalid login credentials" }));
        return this.signInAs(p.id);
      },
      async signOut() {
        currentId = null;
        try { localStorage.removeItem(SESSION); } catch (e) { /* ignore */ }
        notify("SIGNED_OUT");
      },
      async sendPasswordReset() {},
      async setPassword() {},
      async resetDemo() {
        db = seed(); save();
      },
      async loadLists() {
        return {
          clients: db.clients.slice().sort((a, b) => a.name.localeCompare(b.name)),
          materials: db.materials.slice().sort((a, b) => a.name.localeCompare(b.name)),
          serviceTypes: db.serviceTypes.slice().sort((a, b) => a.sort_order - b.sort_order),
          vendors: (db.vendors || []).slice().sort((a, b) => a.name.localeCompare(b.name)),
        };
      },
      async listProfiles() {
        return db.people.slice().sort((a, b) => a.full_name.localeCompare(b.full_name));
      },
      async listInvitations() { return db.invitations.slice(); },
      async latestOpenBills() {
        const d = new Date(); d.setDate(1);
        const iso = (x) => x.toISOString().slice(0, 10);
        const last = new Date(d.getFullYear(), d.getMonth() - 1, 28);
        return { asOf: iso(new Date()), items: db.people.filter((p) => p.role !== "admin").slice(0, 1).map((p) => ({ name: p.full_name, num: "OCT-26", type: "Bill", date: iso(last), due: iso(d), amount: 1200, open: 1200 })) };
      },
      async listEntries(f = {}) {
        let rows = db.entries.filter((e) => isAdmin() || e.user_id === currentId);
        if (f.userId) rows = rows.filter((e) => e.user_id === f.userId);
        if (f.userIds && f.userIds.length) rows = rows.filter((e) => f.userIds.includes(e.user_id));
        if (f.clientId) rows = rows.filter((e) => e.client_id === Number(f.clientId));
        if (f.from) rows = rows.filter((e) => e.entry_date >= f.from);
        if (f.to) rows = rows.filter((e) => e.entry_date <= f.to);
        if (f.since) rows = rows.filter((e) => e.entry_date >= f.since);
        if (f.status) rows = rows.filter((e) => e.status === f.status);
        if (f.notExported) rows = rows.filter((e) => !e.qb_exported_at);
        if (f.exported) rows = rows.filter((e) => e.qb_exported_at);
        rows.sort((a, b) => (b.entry_date + b.created_at).localeCompare(a.entry_date + a.created_at));
        return rows.map(hydrate);
      },
      async saveEntry(entry, materials) {
        validate(entry);
        const mats = (materials || []).filter((m) => (m.name || "").trim()).map((m) => ({
          id: nextId(), material_id: m.material_id || null, name: m.name.trim(), quantity: Number(m.quantity),
          unit: m.unit || "", unit_price: m.unit_price === "" || m.unit_price == null ? null : Number(m.unit_price), is_new: !!m.is_new,
        }));
        const fields = {
          client_id: Number(entry.client_id), property: (entry.property || "").trim(), entry_date: entry.entry_date,
          hours: Number(entry.hours), service_type_id: entry.service_type_id ? Number(entry.service_type_id) : null,
          site_minimum_amount: numOrNull(entry.site_minimum_amount), site_minimum: numOrNull(entry.site_minimum_amount) > 0,
          description: entry.description.trim(), origination: !!entry.origination,
        };
        if (entry.id) {
          const e = db.entries.find((x) => x.id === entry.id);
          if (!e || (!isAdmin() && (e.user_id !== currentId || e.status !== "pending"))) throw new Error("Locked for billing, contact an admin");
          const old = JSON.parse(JSON.stringify(e));
          Object.assign(e, fields, { materials: mats, updated_at: new Date().toISOString() });
          log(e.id, "update", old, JSON.parse(JSON.stringify(e)));
          save();
          return e.id;
        }
        const e = {
          id: uid(), user_id: isAdmin() && entry.user_id ? entry.user_id : currentId, ...fields,
          status: "pending", approved_at: null, qb_exported_at: null, created_at: new Date().toISOString(), materials: mats,
        };
        db.entries.push(e);
        log(e.id, "insert", null, JSON.parse(JSON.stringify(e)));
        save();
        return e.id;
      },
      async deleteEntry(id) {
        const e = db.entries.find((x) => x.id === id);
        if (!e || (!isAdmin() && (e.user_id !== currentId || e.status !== "pending"))) throw new Error("Locked for billing, contact an admin");
        db.entries = db.entries.filter((x) => x.id !== id);
        log(id, "delete", e, null);
        save();
      },
      async unlock(ids) {
        const status = "pending";
        if (!isAdmin()) throw new Error(friendlyError({ message: "permission denied" }));
        db.entries.forEach((e) => {
          if (!ids.includes(e.id)) return;
          const old = JSON.parse(JSON.stringify(e));
          e.status = status;
          e.approved_at = null; e.qb_exported_at = null;
          log(e.id, "update", old, JSON.parse(JSON.stringify(e)));
        });
        save();
      },
      async markExported(ids) {
        db.entries.forEach((e) => { if (ids.includes(e.id)) { e.qb_exported_at = new Date().toISOString(); e.status = "approved"; } });
        save();
      },
      async invite({ email, full_name, role }) {
        email = email.trim().toLowerCase();
        if (db.people.some((p) => p.email === email)) throw new Error("That person already has an account.");
        // In demo mode the invite is accepted right away so you can try signing in as them.
        db.people.push({ id: uid(), email, full_name, role, qb_name: full_name, active: true, combine_same_day: true });
        save();
      },
      async updateProfile(id, patch) {
        const p = db.people.find((x) => x.id === id);
        Object.assign(p, patch);
        save();
      },
      async listAccess() {
        if (!isAdmin()) throw new Error("Only admins can manage people's access.");
        return db.people.map((p) => ({
          ...p,
          last_sign_in_at: p.id === currentId ? new Date().toISOString() : p.last_sign_in_at || null,
          needs_password: !!p.needs_password,
        }));
      },
      async resetPassword(userId) {
        if (!isAdmin()) throw new Error("Only admins can manage people's access.");
        if (userId === currentId) throw new Error("To change your own password, sign out and use Forgot your password.");
        const p = db.people.find((x) => x.id === userId);
        const set = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const r = Array.from({ length: 12 }, () => set[Math.floor(Math.random() * set.length)]).join("");
        p.needs_password = true;
        p.temp_password_set_at = new Date().toISOString();
        save();
        return { temp_password: `${r.slice(0, 4)}-${r.slice(4, 8)}-${r.slice(8)}`, email: p.email, full_name: p.full_name, signed_out: true };
      },
      async saveClient(c) {
        if (db.clients.some((x) => x.name.toLowerCase() === c.name.toLowerCase() && x.id !== c.id)) throw new Error(friendlyError({ message: "duplicate key" }));
        const row = clientRow(c);
        if (c.id) Object.assign(db.clients.find((x) => x.id === c.id), row);
        else db.clients.push({ id: nextId(), ...row });
        save();
      },
      async saveMaterial(m) {
        if (db.materials.some((x) => x.name.toLowerCase() === m.name.toLowerCase() && x.id !== m.id)) throw new Error(friendlyError({ message: "duplicate key" }));
        const row = materialRow(m);
        if (m.id) { Object.assign(db.materials.find((x) => x.id === m.id), row); save(); return m.id; }
        const id = nextId();
        db.materials.push({ id, ...row });
        save();
        return id;
      },
      async saveServiceType(s) {
        const row = serviceRow(s);
        if (s.id) Object.assign(db.serviceTypes.find((x) => x.id === s.id), row);
        else db.serviceTypes.push({ id: nextId(), ...row });
        save();
      },
      async importClients(rows, turnOff, replaceContacts) {
        const ids = new Set(); let added = 0, updated = 0, off = 0;
        Importers.matchByContact(rows, db.clients).forEach((m) => {
          const c = db.clients.find((x) => x.id === m.id); c.name = m.full_name; c.qb_name = m.full_name;
        });
        Importers.customerImportRows(rows).forEach((r) => {
          const n = (r.full_name || "").trim(); if (!n) return;
          let c = db.clients.find((x) => (x.qb_name || "").toLowerCase() === n.toLowerCase()) || db.clients.find((x) => x.name.toLowerCase() === n.toLowerCase());
          if (c) { c.qb_name = n; c.active = true; updated++; } else { c = { id: nextId(), name: n, qb_name: n, properties: [], one_off: false, active: true }; db.clients.push(c); added++; }
          [["email", "contact_email"], ["phone", "phone"], ["contact", "contact_name"]].forEach(([from, to]) => {
            if (r[from] && (replaceContacts || !c[to])) c[to] = r[from];
          });
          if (r.bill_address) c.bill_address = r.bill_address;
          if (r.ship_address) c.ship_address = r.ship_address;
          ids.add(c.id);
        });
        if (turnOff) db.clients.forEach((c) => { if (c.active && !ids.has(c.id) && !/^admin - /i.test(c.name)) { c.active = false; off++; } });
        save();
        return { added, updated, turned_off: off };
      },
      async saveVendor(v) {
        db.vendors = db.vendors || [];
        if (db.vendors.some((x) => x.name.toLowerCase() === v.name.trim().toLowerCase() && x.id !== v.id)) throw new Error(friendlyError({ message: "duplicate key" }));
        if (v.id) Object.assign(db.vendors.find((x) => x.id === v.id), vendorRow(v));
        else db.vendors.push({ id: nextId(), ...vendorRow(v) });
        save();
      },
      async importVendors(rows, turnOff) {
        db.vendors = db.vendors || [];
        const ids = new Set(); let added = 0, updated = 0, off = 0;
        rows.forEach((r) => {
          const n = (r.name || "").trim(); if (!n) return;
          let v = db.vendors.find((x) => x.name.toLowerCase() === n.toLowerCase());
          if (v) {
            ["company", "contact_name", "email", "phone", "address", "account_no"].forEach((k) => { if (r[k]) v[k] = r[k]; });
            if (r.track_1099 != null) v.track_1099 = !!r.track_1099;
            v.name = n; v.active = true; updated++;
          } else { v = { id: nextId(), ...vendorRow(r) }; db.vendors.push(v); added++; }
          ids.add(v.id);
        });
        if (turnOff) db.vendors.forEach((v) => { if (v.active && !ids.has(v.id)) { v.active = false; off++; } });
        save();
        return { added, updated, turned_off: off };
      },
      async importMaterials(rows, turnOff) {
        const ids = new Set(); let added = 0, updated = 0, off = 0;
        rows.forEach((r) => {
          if (!(r.name || "").trim()) return;
          let m = db.materials.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase());
          if (m) { Object.assign(m, materialRow(r)); updated++; } else { m = { id: nextId(), ...materialRow(r) }; db.materials.push(m); added++; }
          ids.add(m.id);
        });
        if (turnOff) db.materials.forEach((m) => { if (m.active && !ids.has(m.id)) { m.active = false; off++; } });
        save();
        return { added, updated, turned_off: off };
      },
      async importServices(rows, turnOff) {
        const ids = new Set(); let added = 0, updated = 0, off = 0;
        rows.forEach((r) => {
          if (!(r.name || "").trim()) return;
          let s = db.serviceTypes.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase());
          if (s) { const keep = s.active; Object.assign(s, serviceRow(r), { active: keep, sort_order: s.sort_order }); updated++; }
          else { s = { id: nextId(), ...serviceRow(r) }; db.serviceTypes.push(s); added++; }
          ids.add(s.id);
        });
        if (turnOff) db.serviceTypes.forEach((x) => { if (x.active && !ids.has(x.id)) { x.active = false; off++; } });
        save();
        return { added, updated, turned_off: off };
      },
      async listNewMaterials() {
        const out = [];
        db.entries.forEach((e) => e.materials.forEach((m) => {
          if (!m.is_new) return;
          const h = hydrate(e);
          out.push({ id: m.id, name: m.name, quantity: m.quantity, unit: m.unit, entry_date: e.entry_date, client_name: h.client_name, person_name: h.person_name });
        }));
        return out;
      },
      async resolveNewMaterial(entryMaterialId, materialId) {
        db.entries.forEach((e) => e.materials.forEach((m) => {
          if (m.id === entryMaterialId) { m.is_new = false; m.material_id = materialId || null; }
        }));
        save();
      },
      async entryHistory(id) {
        return db.history.filter((h) => h.entry_id === id);
      },

      // ---------- receipts and bills ----------
      async listReceipts(f = {}) {
        let rows = db.receipts.filter((r) => isAdmin() || r.user_id === currentId);
        if (f.userId) rows = rows.filter((r) => r.user_id === f.userId);
        if (f.clientId) rows = rows.filter((r) => r.client_id === Number(f.clientId));
        if (f.from) rows = rows.filter((r) => r.purchase_date >= f.from);
        if (f.to) rows = rows.filter((r) => r.purchase_date <= f.to);
        if (f.status) rows = rows.filter((r) => r.status === f.status);
        rows.sort((a, b) => (b.purchase_date + b.created_at).localeCompare(a.purchase_date + a.created_at));
        return rows.map(hydrateReceipt);
      },
      async receiptCandidates({ amount, purchase_date, ref_number, photo_hash, excludeId }) {
        const near = (d) => Math.abs((new Date(d) - new Date(purchase_date)) / 86400000) <= 7;
        const ref = String(ref_number || "").trim().toLowerCase();
        return db.receipts
          .filter((r) => r.id !== excludeId && r.status !== "duplicate")
          .filter((r) => (photo_hash && r.photo_hash === photo_hash) || (ref && String(r.ref_number || "").trim().toLowerCase() === ref) || (Number(r.amount) === Number(amount) && near(r.purchase_date)))
          .map((r) => { const h = hydrateReceipt(r); return { id: h.id, vendor: h.vendor, amount: h.amount, purchase_date: h.purchase_date, ref_number: h.ref_number, photo_hash: h.photo_hash, card_last4: h.card_last4, status: h.status, sent_by: h.person_name, created_at: h.created_at }; });
      },
      async uploadReceiptFile(file) {
        // Demo: kept in this browser as a small copy
        const path = `${currentId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const url = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = reject; fr.readAsDataURL(file); });
        if (url.length > 1500000) { db.receiptFiles[path] = null; save(); return path; } // too big for the demo, keep the receipt without the picture
        db.receiptFiles[path] = url; save();
        return path;
      },
      async receiptFileUrl(path) {
        return (path && db.receiptFiles[path]) || null;
      },
      async receiptFileUrls(paths) {
        const out = {};
        paths.forEach((p) => { if (p && db.receiptFiles[p]) out[p] = db.receiptFiles[p]; });
        return out;
      },
      async saveReceipt(r, admin) {
        validateReceipt(r);
        const row = receiptRow(r, admin && isAdmin());
        if (r.id) {
          const x = db.receipts.find((y) => y.id === r.id);
          if (!x || (!isAdmin() && (x.user_id !== currentId || x.status !== "to_review"))) throw new Error("Already entered in QuickBooks, contact an admin");
          const old = JSON.parse(JSON.stringify(x));
          Object.assign(x, row, { updated_at: new Date().toISOString() });
          receiptRules(x, old);
          logReceipt(x.id, "update", old, x);
          save();
          return x.id;
        }
        const x = {
          id: uid(), user_id: currentId, kind: "receipt", due_date: null, ref_number: null, property: null, notes: null, card_name: null, card_last4: null, reimbursable: false, reimbursed_at: null,
          photo_path: null, photo_name: null, photo_type: null, photo_hash: null, status: "to_review", qb_entered_at: null, qb_entered_by: null,
          billed_at: null, billed_by: null, duplicate_of: null, cleared_matches: [], admin_note: null, ...row,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        if (!isAdmin()) Object.assign(x, { user_id: currentId, status: "to_review", qb_entered_at: null, billed_at: null, reimbursed_at: null });
        receiptRules(x, null);
        db.receipts.push(x);
        logReceipt(x.id, "insert", null, x);
        save();
        return x.id;
      },
      async updateReceipts(ids, patch) {
        if (!isAdmin()) throw new Error(friendlyError({ message: "permission denied" }));
        const row = receiptRow(patch, true);
        db.receipts.forEach((x) => {
          if (!ids.includes(x.id)) return;
          const old = JSON.parse(JSON.stringify(x));
          Object.assign(x, row, { updated_at: new Date().toISOString() });
          receiptRules(x, old);
          logReceipt(x.id, "update", old, x);
        });
        save();
      },
      async deleteReceipt(r, onlyThis) {
        const x = db.receipts.find((y) => y.id === r.id);
        if (!x || (!isAdmin() && (x.user_id !== currentId || x.status !== "to_review"))) throw new Error("Already entered in QuickBooks, contact an admin");
        const gone = db.receipts.filter((y) => y.id === r.id || (x.split_group && !onlyThis && y.split_group === x.split_group));
        db.receipts = db.receipts.filter((y) => !gone.includes(y));
        if (x.photo_path && !db.receipts.some((y) => y.photo_path === x.photo_path)) delete db.receiptFiles[x.photo_path];
        gone.forEach((y) => logReceipt(y.id, "delete", y, null));
        save();
      },
      async listSplit(group) {
        return db.receipts.filter((r) => r.split_group === group).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(hydrateReceipt);
      },
      async receiptHistory(id) {
        return db.receiptHistory.filter((h) => h.receipt_id === id);
      },
      async receiptSettings() {
        return JSON.parse(JSON.stringify(db.receiptSettings));
      },
      async saveReceiptSettings(s) {
        if (!isAdmin()) throw new Error(friendlyError({ message: "permission denied" }));
        Object.assign(db.receiptSettings, { notify_to: s.notify_to.slice(), digest_on: !!s.digest_on, notify_each: !!s.notify_each, cards: JSON.parse(JSON.stringify(s.cards)) }); save();
      },
      async receiptCards() {
        return JSON.parse(JSON.stringify(db.receiptSettings.cards || []));
      },
      async notifyReceipt() {
        return { ok: true, demo: true }; // demo mode doesn't send email
      },

      // ---------- mileage ----------
      async mileageRate() {
        return db.mileageRate === undefined ? 0.725 : db.mileageRate;
      },
      async saveMileageRate(rate) {
        if (!isAdmin()) throw new Error("You don't have permission to do that.");
        db.mileageRate = numOrNull(rate); save();
      },
      async listTrips(f = {}) {
        db.trips = db.trips || [];
        const rate = await this.mileageRate();
        return db.trips.filter((t) => (isAdmin() || t.user_id === currentId) && (!f.userId || t.user_id === f.userId) &&
          (!f.from || t.trip_date >= f.from) && (!f.to || t.trip_date <= f.to) &&
          (f.paid !== "paid" || t.paid_at) && (f.paid !== "unpaid" || !t.paid_at))
          .sort((a, b) => (a.trip_date === b.trip_date ? (a.created_at < b.created_at ? 1 : -1) : a.trip_date < b.trip_date ? 1 : -1))
          .map((t) => normalizeTrip({ ...t, client: db.clients.find((c) => c.id === t.client_id) || null, person: db.people.find((p) => p.id === t.user_id) || null }, rate));
      },
      async saveTrip(t) {
        db.trips = db.trips || [];
        validateTrip(t);
        const row = tripRow(t);
        if (t.id) {
          const x = db.trips.find((y) => y.id === t.id);
          if (!x) throw new Error("That trip isn't there any more.");
          if (x.paid_at && !isAdmin()) throw new Error(friendlyError({ message: "mileage_paid" }));
          Object.assign(x, row, { updated_at: new Date().toISOString() }); save(); return x.id;
        }
        const x = { id: uid(), user_id: currentId, ...row, rate: await this.mileageRate(), paid_at: null, paid_by: null, created_at: new Date().toISOString() };
        db.trips.push(x); save(); return x.id;
      },
      async deleteTrip(id) {
        const x = (db.trips || []).find((y) => y.id === id);
        if (x && x.paid_at && !isAdmin()) throw new Error("This trip has already been paid, so it can't be deleted.");
        db.trips = (db.trips || []).filter((y) => y.id !== id); save();
      },
      async markTripsPaid(ids, paid) {
        if (!isAdmin()) throw new Error("You don't have permission to do that.");
        (db.trips || []).forEach((t) => { if (ids.includes(t.id)) { t.paid_at = paid ? new Date().toISOString() : null; t.paid_by = paid ? currentId : null; } });
        save();
      },

      // ---------- clock in and out ----------
      async listClock(f = {}) {
        db.clock = db.clock || [];
        return db.clock.filter((c) => (isAdmin() || c.user_id === currentId) && (!f.userId || c.user_id === f.userId) &&
          (!f.from || c.clock_in >= f.from) && (!f.to || c.clock_in < f.to)).sort((a, b) => (a.clock_in < b.clock_in ? 1 : -1)).map((c) => ({ ...c }));
      },
      async openClock(userId) {
        db.clock = db.clock || [];
        const c = db.clock.find((x) => x.user_id === userId && !x.clock_out);
        return c ? { ...c } : null;
      },
      async clockIn(userId) {
        db.clock = db.clock || [];
        if (db.clock.some((x) => x.user_id === userId && !x.clock_out)) throw new Error("You're already clocked in.");
        const row = { id: uid(), user_id: userId, clock_in: new Date().toISOString(), clock_out: null, note: null };
        db.clock.push(row); save(); return { ...row };
      },
      async saveClock(row) {
        db.clock = db.clock || [];
        if (row.clock_out && !(row.clock_out > row.clock_in)) throw new Error("Clock out has to be after clock in.");
        if (row.clock_out && Date.parse(row.clock_out) - Date.parse(row.clock_in) > 24 * 3600000) throw new Error("One stretch can't be longer than 24 hours.");
        let c = row.id && db.clock.find((x) => x.id === row.id);
        if (!c) { c = { id: uid(), user_id: row.user_id || currentId }; db.clock.push(c); }
        Object.assign(c, { clock_in: row.clock_in, clock_out: row.clock_out || null, note: row.note || null });
        if (row.auto_closed !== undefined) c.auto_closed = !!row.auto_closed;
        save(); return { ...c };
      },
      async closeForgottenClocks() {
        const lim = (await this.clockMaxHours()) * 3600000;
        let n = 0;
        (db.clock || []).forEach((c) => {
          if (!c.clock_out && (isAdmin() || c.user_id === currentId) && Date.now() - Date.parse(c.clock_in) >= lim) {
            c.clock_out = new Date(Date.parse(c.clock_in) + lim).toISOString(); c.auto_closed = true; n++;
          }
        });
        if (n) save();
        return n;
      },
      async clockMaxHours() {
        return db.clockMaxHours === undefined ? 12 : db.clockMaxHours;
      },
      async saveClockMaxHours(h) {
        db.clockMaxHours = h; save();
      },
      async deleteClock(id) {
        db.clock = (db.clock || []).filter((x) => x.id !== id); save();
      },
      async markClockLogged(id, { addHours = 0, skipped } = {}) {
        const c = (db.clock || []).find((x) => x.id === id);
        if (!c) throw new Error("That clock stretch is gone.");
        c.logged_hours = Math.round((Number(c.logged_hours || 0) + Number(addHours || 0)) * 100) / 100;
        if (skipped !== undefined) c.skipped = !!skipped;
        save(); return { ...c };
      },
    };
  }

  window.Store = LIVE ? makeLiveStore() : makeDemoStore();
  window.Store.friendlyError = friendlyError;
  window.Store.tripMiles = tripMiles;
})();
