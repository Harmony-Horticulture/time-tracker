// =====================================================================
// receipt-notify: when "An email for every receipt" is turned on in
// Receipts > Settings, emails each new receipt or invoice to the people
// listed there, with the photo or PDF attached. (Most days the morning
// summary, receipt-digest, is enough.) The app calls it right after a
// receipt is saved.
//
// Secret to set in Supabase (Edge Functions > Secrets), the same one the
// report app's send-report function uses:
//   GMAIL_APP_PASSWORD   the 16-letter Google app password for the
//                        sending mailbox
// Optional:
//   GMAIL_USER           sending mailbox (default accounting@harmonyhorticulture.com)
//   TIME_TRACKER_URL     the app's web address, e.g.
//                        https://harmony-horticulture.github.io/time-tracker/
// SUPABASE_URL, SUPABASE_ANON_KEY and the service key are provided automatically.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const niceDate = (s: string | null) => {
  if (!s) return "";
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};
const TYPE: Record<string, string> = { billable: "Billable", estimated: "Estimated job", overhead: "Field/Office Supplies" };
const PAID: Record<string, string> = { card: "Company card", personal: "Paid personally", account: "Invoice to pay" };

// Newer Supabase projects provide the secret key as SUPABASE_SECRET_KEYS ({"default": "sb_secret_..."});
// older ones as SUPABASE_SERVICE_ROLE_KEY.
function serviceKey() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const k = keys.default || Object.values(keys)[0];
    if (k) return String(k);
  } catch { /* fall back below */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    // Reads the receipt as the person who sent it, so the database security rules apply
    const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userData } = await asUser.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ error: "Please sign in again." }, 401);

    const body = await req.json();
    const { data: r, error } = await asUser
      .from("receipts")
      .select("*, client:clients(name), person:profiles!receipts_user_id_fkey(full_name,email)")
      .eq("id", String(body.receipt_id || ""))
      .single();
    if (error || !r) return json({ error: "Receipt not found." }, 404);

    // The settings and the file are read with the service key (only inside Supabase)
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });
    const { data: settings } = await admin.from("receipt_settings").select("notify_to, notify_each").eq("id", 1).maybeSingle();
    if (!settings?.notify_each) return json({ ok: true, sent: false, reason: "Only the morning summary is on" });
    const sender = String(r.person?.email || user.email || "").toLowerCase();
    const to = ((settings?.notify_to as string[]) || [])
      .map((e) => String(e).trim().toLowerCase())
      .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
      .filter((e) => e !== sender); // no email to yourself about your own receipt
    if (!to.length) return json({ ok: true, sent: false, reason: "No one to email" });

    const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
    if (!pass) return json({ error: "Email isn't set up yet. Add the GMAIL_APP_PASSWORD secret in Supabase (see docs/SETUP.md)." }, 500);
    const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";

    let appUrl = Deno.env.get("TIME_TRACKER_URL") || String(body.app_url || "");
    if (!/^https?:\/\//.test(appUrl)) appUrl = "https://harmony-horticulture.github.io/time-tracker/";
    if (!appUrl.endsWith("/")) appUrl += "/";
    const link = `${appUrl}#receipt=${r.id}`;
    const completeLink = `${appUrl}#receipt=${r.id}&complete=1`;

    const who = r.person?.full_name || r.person?.email || "Someone";
    const isBill = r.kind === "bill";
    const label = isBill ? "Invoice" : Number(r.amount) < 0 ? "Return or credit" : "Receipt";
    const client = r.cost_type === "overhead" ? "Field/Office Supplies" : r.client?.name || "";
    const warnings = (Array.isArray(body.warnings) ? body.warnings : []).slice(0, 5).map((w: unknown) => String(w).slice(0, 200));
    const subject = `${label}: ${r.vendor} ${money(Number(r.amount))} · ${client} · ${TYPE[r.cost_type] || ""} · from ${who}`;

    const rows: [string, string][] = [
      ["Vendor", r.vendor],
      ["Amount", money(Number(r.amount))],
      ["Date", niceDate(r.purchase_date)],
      ...(isBill && r.due_date ? [["Due", niceDate(r.due_date)] as [string, string]] : []),
      ["For", r.cost_type === "overhead" ? client : `${client}${r.property ? ` · ${r.property}` : ""} (${TYPE[r.cost_type]})`],
      ["Paid with", r.paid_with === "card" ? `${r.card_name || "Company card"}${r.card_last4 ? " " + r.card_last4 : ""}` : PAID[r.paid_with]],
      ...(r.reimbursable ? [["Reimbursable", `Yes, pay back ${r.person?.full_name || "them"}`] as [string, string]] : []),
      ...(r.ref_number ? [[isBill ? "Invoice #" : "Receipt #", r.ref_number] as [string, string]] : []),
      ["Reason", r.notes || ""],
      ["Sent in by", `${who}, ${new Date(r.created_at).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`],
    ];

    // Attach the photo or PDF (up to 10 MB)
    const attachments: { filename: string; content: Uint8Array; contentType?: string }[] = [];
    let attachNote = r.photo_path ? "" : "No photo or file was added.";
    if (r.photo_path) {
      const { data: file } = await admin.storage.from("receipts").download(r.photo_path);
      if (file && file.size <= 10 * 1024 * 1024) {
        const ext = (r.photo_path.match(/\.([a-z0-9]+)$/i) || [])[1] || "jpg";
        attachments.push({ filename: `${r.vendor} ${r.purchase_date}.${ext}`.replace(/[\\/:*?"<>|]/g, "-"), content: new Uint8Array(await file.arrayBuffer()), contentType: r.photo_type || file.type || undefined });
      } else attachNote = "The file is too large to attach. Open it in the app.";
    }

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(appUrl)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:28px 28px 8px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">New ${esc(label.toLowerCase())} · ${esc(TYPE[r.cost_type] || "")}</p>
    <h1 style="margin:0 0 18px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">${esc(r.vendor)} · ${esc(money(Number(r.amount)))}</h1>
    ${warnings.length ? `<div style="margin:0 0 18px;padding:12px 14px;border-left:4px solid #F065A5;background:#FDE7F1;font-size:14px;line-height:1.5;"><strong>Possible duplicate.</strong> ${warnings.map(esc).join("<br>")}</div>` : ""}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.5;">
      ${rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#595959;white-space:nowrap;vertical-align:top;width:130px;">${esc(k)}</td><td style="padding:6px 0;border-bottom:1px solid #E2E2E2;">${esc(v)}</td></tr>`).join("")}
    </table>
    <p style="margin:16px 0 0;font-size:13px;color:#595959;">${attachments.length ? "The receipt is attached." : esc(attachNote)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;"><tr><td style="background:#009344;border-radius:8px;">
      <a href="${esc(completeLink)}" style="display:inline-block;padding:13px 24px;color:#FFFFFF;font-weight:700;font-size:15px;text-decoration:none;">Mark complete</a>
    </td><td style="width:10px"></td><td style="border:1px solid #C9C9C9;border-radius:8px;"><a href="${esc(link)}" style="display:inline-block;padding:12px 18px;color:#1A1A1A;font-weight:600;font-size:15px;text-decoration:none;">Open in the app</a></td></tr></table>
    <p style="margin:0 0 22px;font-size:13px;color:#595959;line-height:1.5;">Nothing has gone to QuickBooks. Reply to this email to reach ${esc(who)}.</p>
  </td></tr>
  <tr><td style="padding:0 28px 22px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture · Time Tracker</div></td></tr>
</table></td></tr></table></body></html>`;
    const text = `New ${label.toLowerCase()} from ${who}\n\n${warnings.length ? "POSSIBLE DUPLICATE: " + warnings.join("; ") + "\n\n" : ""}${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${attachments.length ? "The receipt is attached." : attachNote}\n\nMark complete: ${completeLink}\n\nNothing has gone to QuickBooks.`;

    try {
      const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } });
      await mailer.sendMail({
        from: { name: "Harmony Horticulture Receipts", address: mailbox },
        to,
        replyTo: sender || undefined,
        subject, html, text, attachments,
      });
    } catch (err) {
      console.error("Gmail error", err);
      return json({ error: "Gmail didn't accept the message. Check the GMAIL_APP_PASSWORD secret in Supabase (see docs/SETUP.md)." }, 502);
    }
    return json({ ok: true, sent: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong emailing the receipt." }, 500);
  }
});
