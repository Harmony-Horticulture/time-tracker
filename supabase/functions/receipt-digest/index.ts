// =====================================================================
// receipt-digest: the morning summary. Emails everyone on Receipts >
// Settings a list of every receipt and invoice sent in the day before
// (Arizona time), with each photo shown beside its details (and every photo
// or PDF also attached), the details laid out to copy into QuickBooks, and a
// Mark complete button for each one.
//
// Runs every day at 7 AM Arizona time from a Supabase cron job (see
// supabase/07_receipts.sql and docs/SETUP.md). No email on a day when
// nothing came in.
//
// Secrets (Edge Functions > Secrets):
//   DIGEST_KEY           optional: a long random password the cron job sends.
//                        If not set, the key saved in the vault as
//                        receipt_digest_key is used instead.
//   GMAIL_APP_PASSWORD   the same one send-report and receipt-notify use
// Optional:
//   GMAIL_USER           sending mailbox (default accounting@harmonyhorticulture.com)
//   TIME_TRACKER_URL     default https://harmony-horticulture.github.io/time-tracker/
//
// POST body (all optional): { "date": "2026-12-09" } for a given day,
// { "force": true } to send again for a day already sent.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return { y, m, d }; };
const usDate = (s: string | null) => { if (!s) return ""; const { y, m, d } = ymd(s); return `${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}/${y}`; };
const longDate = (s: string) => { const { y, m, d } = ymd(s); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); };
const azTime = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const TYPE: Record<string, string> = { billable: "Billable", estimated: "Estimated job", overhead: "Field/Office Supplies" };
const PAID: Record<string, string> = { card: "Company card", personal: "Paid personally", account: "Invoice to pay" };
// deno-lint-ignore no-explicit-any
const paidText = (r: any) => (r.paid_with === "card" ? `${r.card_name || "Company card"}${r.card_last4 ? " " + r.card_last4 : ""}` : PAID[r.paid_with] || r.paid_with);
const vendorKey = (v: string) => String(v || "").toLowerCase().replace(/#\s*\d+/g, " ").replace(/\b(the|inc|llc|co|corp|company|ltd|of)\b/g, " ").replace(/[^a-z0-9]+/g, "");
const sameVendor = (a: string, b: string) => { const x = vendorKey(a), y = vendorKey(b); if (!x || !y) return false; if (x === y) return true; const s = x.length < y.length ? x : y, l = x.length < y.length ? y : x; return s.length >= 4 && l.startsWith(s); };

function serviceKey() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const k = keys.default || Object.values(keys)[0];
    if (k) return String(k);
  } catch { /* fall back below */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });
    // The cron job's key must match DIGEST_KEY, or, when that secret isn't
    // set, the receipt_digest_key saved in the database vault.
    const sent = req.headers.get("x-digest-key") || "";
    const envKey = Deno.env.get("DIGEST_KEY") || "";
    let allowed = false;
    if (sent && envKey) allowed = sent === envKey;
    else if (sent) {
      const { data } = await sb.rpc("receipt_digest_key_ok", { p_key: sent });
      allowed = data === true;
    }
    if (!allowed) return json({ error: "Not allowed" }, 401);
    const body = await req.json().catch(() => ({}));

    // Yesterday in Arizona (no daylight saving: always UTC-7)
    const az = new Date(Date.now() - 7 * 3600000);
    az.setUTCDate(az.getUTCDate() - 1);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? String(body.date) : az.toISOString().slice(0, 10);
    const start = new Date(`${day}T00:00:00-07:00`);
    const end = new Date(start.getTime() + 86400000);

    const { data: settings } = await sb.from("receipt_settings").select("*").eq("id", 1).maybeSingle();
    if (!settings) return json({ ok: false, error: "Receipts isn't set up" }, 500);
    if (!settings.digest_on && !body.force) return json({ ok: true, sent: false, reason: "Morning summary is off" });
    if (settings.digest_last === day && !body.force) return json({ ok: true, sent: false, reason: "Already sent for " + day });
    const to = ((settings.notify_to as string[]) || []).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length) return json({ ok: true, sent: false, reason: "No one to email" });

    const sel = "*, client:clients(name,qb_name), person:profiles!receipts_user_id_fkey(full_name,email)";
    const { data: rows, error } = await sb.from("receipts").select(sel).gte("created_at", start.toISOString()).lt("created_at", end.toISOString()).order("created_at");
    if (error) throw error;
    if (!rows || !rows.length) {
      await sb.from("receipt_settings").update({ digest_last: day }).eq("id", 1);
      return json({ ok: true, sent: false, reason: "Nothing came in on " + day });
    }

    // Possible duplicates: same photo, or same vendor and amount within 3 days, among the last 90 days
    const since = new Date(start.getTime() - 90 * 86400000).toISOString().slice(0, 10);
    const { data: recent } = await sb.from("receipts").select("id, vendor, amount, purchase_date, photo_hash, status, created_at, split_group, person:profiles!receipts_user_id_fkey(full_name)").gte("purchase_date", since).neq("status", "duplicate");
    // deno-lint-ignore no-explicit-any
    const dupesOf = (r: any) => (recent || []).filter((o: any) => o.id !== r.id && !(r.split_group && o.split_group === r.split_group) && !(r.cleared_matches || []).includes(o.id) && (
      (r.photo_hash && o.photo_hash === r.photo_hash) ||
      (Math.round(Number(o.amount) * 100) === Math.round(Number(r.amount) * 100) && sameVendor(o.vendor, r.vendor) &&
        Math.abs(Date.parse(o.purchase_date) - Date.parse(r.purchase_date)) <= 3 * 86400000)));

    let appUrl = Deno.env.get("TIME_TRACKER_URL") || "https://harmony-horticulture.github.io/time-tracker/";
    if (!appUrl.endsWith("/")) appUrl += "/";

    // Attach the photos and PDFs, up to about 20 MB in all (Gmail's limit is 25 MB).
    // Photos are also shown in the email itself, beside their details, so each
    // one can be checked against the gray box without opening the attachment.
    const attachments: { filename: string; content: Uint8Array; contentType?: string; cid?: string; contentDisposition?: "inline" | "attachment" }[] = [];
    let attachedBytes = 0;
    const LIMIT = 20 * 1024 * 1024;
    // One entry per file: parts of a split receipt share one photo, so it is attached and shown once
    type FileInfo = { no: number; attached: boolean; cid?: string; url?: string; pdf: boolean };
    const files = new Map<string, FileInfo>();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.photo_path || files.has(r.photo_path)) continue;
      const ext = ((r.photo_path.match(/\.([a-z0-9]+)$/i) || [])[1] || "jpg").toLowerCase();
      const info: FileInfo = { no: i, attached: false, pdf: r.photo_type === "application/pdf" || ext === "pdf" };
      files.set(r.photo_path, info);
      // A link to the full-size file, good for 30 days
      const { data: signed } = await sb.storage.from("receipts").createSignedUrl(r.photo_path, 30 * 86400);
      if (signed?.signedUrl) info.url = signed.signedUrl;
      const { data: file } = await sb.storage.from("receipts").download(r.photo_path);
      if (!file || attachedBytes + file.size > LIMIT) continue;
      const content = new Uint8Array(await file.arrayBuffer());
      const type = r.photo_type || file.type || undefined;
      attachedBytes += file.size;
      info.attached = true;
      attachments.push({
        filename: `${String(i + 1).padStart(2, "0")} ${r.vendor} ${r.purchase_date} ${Math.abs(Number(r.amount)).toFixed(2)}.${ext}`.replace(/[\\/:*?"<>|]/g, "-"),
        content, contentType: type,
      });
      // Show it in the email too, if it's a picture email programs can display and there's room
      const showable = /^image\/(jpeg|png|gif|webp)$/.test(String(type || "")) || (!type && /^(jpe?g|png|gif|webp)$/.test(ext));
      if (showable && attachedBytes + file.size <= LIMIT) {
        attachedBytes += file.size;
        info.cid = `receipt-${i + 1}@harmony`;
        attachments.push({ filename: `photo-${String(i + 1).padStart(2, "0")}.${ext}`, content, contentType: type, cid: info.cid, contentDisposition: "inline" });
      }
    }

    const total = rows.reduce((s: number, r: { amount: number }) => s + Number(r.amount), 0);
    const reimb = rows.filter((r: { reimbursable: boolean }) => r.reimbursable);
    // deno-lint-ignore no-explicit-any
    const block = (r: any, i: number) => {
      const who = r.person?.full_name || r.person?.email || "Someone";
      const customer = r.cost_type === "overhead" ? "Field/Office Supplies (no client)" : `${r.client?.qb_name || r.client?.name || ""}${r.property && r.property !== r.client?.name ? " · " + r.property : ""} (${TYPE[r.cost_type]})`;
      const lines: [string, string][] = [
        ["Vendor", r.vendor],
        ["Date", usDate(r.purchase_date)],
        ["Amount", money(Number(r.amount))],
        ["Paid with", paidText(r) + (r.paid_with === "account" && r.due_date ? `, due ${usDate(r.due_date)}` : "")],
        ["Customer", customer + (r.split_group ? ` (split receipt, total ${money(Number(r.split_total))})` : "")],
        ...(r.ref_number ? [[r.kind === "bill" ? "Invoice #" : "Receipt #", r.ref_number] as [string, string]] : []),
        ...(r.reimbursable ? [["Reimburse", who] as [string, string]] : []),
        ["Memo", `${r.notes || ""} (sent in by ${who})`],
        ...(r.invoice_note ? [["For invoicing", r.invoice_note] as [string, string]] : []),
      ];
      const dups = dupesOf(r);
      const f = r.photo_path ? files.get(r.photo_path) : undefined;
      const no = f ? String(f.no + 1).padStart(2, "0") : "";
      const note = !f ? "" : !f.attached ? "Too large to attach. Use the link or open it in the app." : `Also attached as file ${no}${f.no !== i ? " (the same photo as the other part of this split receipt)" : ""}.`;
      const open = f?.url ? `<a href="${esc(f.url)}" style="color:#009344;font-weight:600;">${f.pdf ? "Open the PDF" : "Open full size"}</a>` : "";
      // The photo, or a PDF tile, beside the details
      const side = !f
        ? `<div style="border:1px dashed #C9C9C9;border-radius:6px;padding:28px 12px;text-align:center;font-size:12px;color:#595959;">No photo or file was added</div>`
        : f.cid
        ? `<a href="${esc(f.url || appUrl + "#receipt=" + r.id)}" style="text-decoration:none;"><img src="cid:${esc(f.cid)}" width="224" alt="Photo of the ${esc(r.vendor)} ${r.kind === "bill" ? "invoice" : "receipt"}" style="display:block;width:100%;max-width:224px;height:auto;border:1px solid #E2E2E2;border-radius:6px;"></a>`
        : `<div style="border:1px solid #E2E2E2;border-radius:6px;background:#F7F7F5;padding:22px 12px;text-align:center;"><div style="font-size:22px;font-weight:700;letter-spacing:2px;color:#5F351B;">${f.pdf ? "PDF" : "FILE"}</div><div style="margin-top:4px;font-size:12px;color:#595959;">${f.pdf ? "PDFs can't show inside an email." : "This kind of photo can't show inside an email."}</div></div>`;
      const sideNote = [open, esc(note)].filter(Boolean).join("<br>");
      return `
  <tr><td style="padding:18px 28px 6px;border-top:1px solid #E2E2E2;">
    <p style="margin:0 0 4px;color:#F065A5;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;">${String(i + 1).padStart(2, "0")} · ${r.kind === "bill" ? "Invoice" : "Receipt"}${r.reimbursable ? " · Reimbursable" : ""} · sent in by ${esc(who)}, ${esc(azTime(r.created_at))}</p>
    <h2 style="margin:0 0 10px;color:#5F351B;font-size:18px;font-weight:400;">${esc(r.vendor)} · ${esc(money(Number(r.amount)))}</h2>
    ${dups.length ? `<div style="margin:0 0 10px;padding:8px 12px;border-left:4px solid #F065A5;background:#FDE7F1;font-size:13px;"><strong>Possible duplicate</strong> of ${dups.slice(0, 3).map((o: any) => `${esc(o.vendor)} ${esc(money(Number(o.amount)))} on ${esc(usDate(o.purchase_date))} (${esc(o.person?.full_name || "")})`).join("; ")}</div>` : ""}
    <!--[if mso]><table role="presentation" width="584" cellpadding="0" cellspacing="0"><tr><td width="344" valign="top"><![endif]-->
    <div style="display:inline-block;vertical-align:top;width:100%;max-width:344px;margin:0 12px 10px 0;">
      <div style="font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.6;background:#F7F7F5;border:1px solid #E2E2E2;border-radius:6px;padding:10px 12px;white-space:pre-wrap;word-break:break-word;">${lines.map(([k, v]) => `${esc(k)}: ${esc(v)}`).join("<br>")}</div>
    </div><!--[if mso]></td><td width="16"></td><td width="224" valign="top"><![endif]--><div style="display:inline-block;vertical-align:top;width:100%;max-width:224px;margin:0 0 10px;">
      ${side}
      ${sideNote ? `<p style="margin:6px 0 0;font-size:12px;line-height:1.5;color:#595959;">${sideNote}</p>` : ""}
    </div>
    <!--[if mso]></td></tr></table><![endif]-->
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:12px 0 8px;"><tr>
      ${r.status === "entered" ? `<td style="font-size:13px;color:#006B31;font-weight:700;padding-right:12px;">Already marked complete</td>` : `<td style="background:#009344;border-radius:6px;"><a href="${esc(appUrl)}#receipt=${r.id}&complete=1" style="display:inline-block;padding:9px 16px;color:#FFFFFF;font-weight:700;font-size:13px;text-decoration:none;">Mark complete</a></td><td style="width:10px"></td>`}
      <td style="border:1px solid #C9C9C9;border-radius:6px;"><a href="${esc(appUrl)}#receipt=${r.id}" style="display:inline-block;padding:8px 14px;color:#1A1A1A;font-weight:600;font-size:13px;text-decoration:none;">Open in the app</a></td>
    </tr></table>
  </td></tr>`;
    };

    const subject = `Receipts for ${longDate(day)}: ${rows.length} ${rows.length === 1 ? "item" : "items"}, ${money(total)}`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(appUrl)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:26px 28px 14px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Morning summary</p>
    <h1 style="margin:0 0 12px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">Receipts sent in ${esc(longDate(day))}</h1>
    <p style="margin:0;font-size:14px;line-height:1.55;">${rows.length} ${rows.length === 1 ? "receipt or invoice" : "receipts and invoices"}, ${esc(money(total))} in all${reimb.length ? `, ${reimb.length} reimbursable` : ""}. Each photo is shown beside its details so you can check them against each other, and every photo or PDF is also attached, numbered to match the list. Copy the gray box into QuickBooks, then tap <strong>Mark complete</strong>.</p>
  </td></tr>
  ${rows.map(block).join("")}
  <tr><td style="padding:16px 28px 22px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture · Time Tracker · Nothing has gone to QuickBooks. <a href="${esc(appUrl)}#receipts" style="color:#009344;">Open the review queue</a></div></td></tr>
</table></td></tr></table></body></html>`;
    // deno-lint-ignore no-explicit-any
    const text = `Receipts sent in ${longDate(day)}: ${rows.length}, ${money(total)}\n\n` + rows.map((r: any, i: number) => `${String(i + 1).padStart(2, "0")}. ${r.vendor} ${money(Number(r.amount))} on ${usDate(r.purchase_date)}, ${paidText(r)}, ${r.cost_type === "overhead" ? "Field/Office Supplies" : r.client?.name}. ${r.notes || ""}${r.photo_path && files.get(r.photo_path)?.url ? `\nPhoto or PDF: ${files.get(r.photo_path)!.url}` : ""}\nMark complete: ${appUrl}#receipt=${r.id}&complete=1`).join("\n\n");

    const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
    if (!pass) return json({ error: "GMAIL_APP_PASSWORD isn't set" }, 500);
    const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";
    const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } });
    await mailer.sendMail({ from: { name: "Harmony Horticulture Receipts", address: mailbox }, to, subject, html, text, attachments });
    await sb.from("receipt_settings").update({ digest_last: day }).eq("id", 1);
    return json({ ok: true, sent: true, day, count: rows.length, attached: attachments.filter((a) => !a.cid).length, shown: attachments.filter((a) => a.cid).length });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong sending the morning summary." }, 500);
  }
});
