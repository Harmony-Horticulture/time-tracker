# Harmony Horticulture Time Tracker

A simple web app for logging billable time and materials, for consultants on their phones and admins at a computer. Built from the Time Tracking App user stories (version 3, November 2026).

**Setting it up:** follow [docs/SETUP.md](docs/SETUP.md). Until then the app runs in demo mode with sample data kept in your browser.

## What it does

**Everyone (consultant or admin)**
- Signs in with their own account (invite-only; after 5 wrong passwords they're sent to reset it)
- Logs time: client search (2+ letters, recent clients first, one-off customers marked), property, date (defaults to today; warns for future dates or more than 7 days back), hours in 0.25 steps with + and − buttons, service (their own QuickBooks services first, then shared ones), description up to 500 characters with a microphone for dictation, a site minimum amount and an origination flag
- Adds materials from the Materials Price List, each in its own unit (tbsp, cup, oz…) shown beside the quantity on phones and computers, or types a new one, picks its unit, and it's flagged for an admin to review
- Sees their day and week with totals, with weekdays that have no time highlighted
- **My earlier entries** under Today on Log time: opens and closes, shows the last 60 days newest first by day (Show older entries for more), with Edit and Delete
- Edits or deletes their own entries until they go into a QuickBooks file
- **Combine same day** (on for everyone; an admin can turn it off per person under People): a new entry identical in day, client, property, service, origination and site minimum to one of their entries not yet in a QuickBooks file is added to it instead of saved separately. The hours add up, the descriptions are joined, and the materials are added. If the joined description would be over 500 characters it's saved as its own entry
- Downloads their own time as a branded Excel file
- **Clock in / Clock out** at the top of Log time, for everyone: clock in when starting a task or arriving at a property; clocking out fills the hours (nearest quarter hour) and date into the form, and they pick the client, service and description. Punches show on My time
- **Clocked time not logged yet**: after clocking out a box says the hours aren't logged until the entry is saved. Any clock stretch with hours not saved as a time entry shows a pink reminder at the top of every page (Log it now, or Not work time) and a "not logged" tag in the clock history. Clocked time split between clients keeps the rest filled in after each save. Admins see everyone's on Time reports under Clocked but not logged
- **Receipts:** sends in every receipt or invoice with a photo, scan or PDF: vendor, total (or a return/credit), date of purchase (today unless changed), the card it was paid with (Stephanie's card, Kasey's card, another card, paid personally, or an invoice not paid yet), an optional **Reimbursable** box, the client (Billable or Estimated job) or **Field/Office Supplies**, and the reason for the purchase. Their name and the time are added automatically. Before saving it warns if it looks like one anyone already sent in. People can edit or delete their own until an admin has dealt with it
- **Split between clients:** one receipt can be split across several clients, with an amount, Billable or Estimated job, and its own reason for the purchase for each. The amounts must add up to the total. Each client's part is billed on its own, and marking one part complete in QuickBooks marks them all. An optional **Note for invoicing** travels with the receipt to the review queue, the reports and the morning email
- **Receipts in a spreadsheet:** everyone can download their own receipts for a year from My receipts, and admins can download everyone's (or one person's) for any dates from Receipts > Reports. Edit the sheet in Excel and use **Upload changes**: the app shows every change first, then saves it. People can only change their own receipts that the office hasn't handled yet.
- **QuickBooks sheet with photos:** in the review queue, a Photo column shows a thumbnail of each receipt (click it to see it larger), and **QuickBooks sheet with photos** downloads one web page with each photo beside its QuickBooks details. Each detail has a Copy button. Click a photo to enlarge it, drag it into QuickBooks, or save it.
- **Mileage:** logs each work drive in three steps: the day, where they went (a client, with quick picks for clients they logged time for that day, or any place like a supply store) and the miles, with a **there and back** box that doubles them. It shows the miles and dollar amount before saving, and lists their trips by month as **Paid** or **Not paid yet**. Unpaid trips can be edited or deleted
- **All apps** in the menu (or tap the Harmony logo) opens the home page with every Harmony app their role can use (it lives in the report-building app: `home.html`). Admins also get **Leads** in the menu, which opens the Harmony Leads board
- Opens the report-building app from **Build a report** in the menu (set its address as `REPORT_BUILDER_URL` in `js/config.js`)
- Opens the **SOPs** library from the menu: every SOP to read on screen or download as a PDF (it lives in the report-building app, same login)

**Admins**
- **Not billed yet** (top of Time reports): billable hours not yet in a QuickBooks file and billable receipts not yet marked billed, with how many are more than 2 weeks old. **Show this time** and **Open in Receipts** jump straight to them
- **Time reports:** all time filtered by date range, person, client, and whether it's in a QuickBooks file yet
- Edit anyone's entry (every change is kept in the entry's history), and unlock entries that are already in a QuickBooks file
- Download: the filtered list, **Time by person** (summary tab plus one tab per person, people with no time show 0), a **client summary** of time and materials (one client, or every client with one tab each), and a **QuickBooks file** in the same columns as the QuickBooks bill sheet (Product/Service, Description, Qty, Customer). Entries go into a QuickBooks file only once, and anything that can't be billed yet is listed on a "Held back" tab
- **Consultant check:** before paying a consultant's bill, pick the person and month and add the bill or time log they sent (their own time log, or the QuickBooks bill sheet). The app lines it up visit by visit against the time they logged here and lists anything that doesn't match: on the bill but not in the app, in the app but not on the bill, or different hours. It also shows the bill total, what you've paid, what's still owed, and any of their bills QuickBooks still shows as unpaid (from the dashboard's A/P report). Download it as a branded Excel file. Nothing is saved or changed
- **Receipts review queue:** every receipt and invoice with filters (status, type, reimbursable, person, client, dates, only possible duplicates). Open one to see the photo, **Copy for QuickBooks**, download the photo or PDF, fix any detail, and check its duplicate flags: **Not a duplicate**, or **Set this one aside**. **Mark complete** once it's keyed into QuickBooks (nothing is sent to QuickBooks), **Mark billed to client** once a billable cost is invoiced, and **Mark reimbursed** once someone's paid back. Every change is kept in the receipt's history
- **Morning summary email** at 7 AM with the day before's receipts: photos and PDFs attached, the details laid out to copy into QuickBooks, and a **Mark complete** button for each (it opens the app to confirm). An email per receipt can be turned on too
- **Duplicate check:** flags receipts with the same photo, the same vendor and receipt/invoice number, the same vendor and amount within 3 days, or the same amount on the same day and card. It also flags billable receipts where materials were logged on a time entry for the same client within a day, so the same purchase isn't billed twice
- **Receipts reports** (branded Excel): **Reimbursable** (by person, any date range), **Unbilled client costs** (by client), **Likely duplicates** (pairs side by side) and a **Monthly list by card** to check against the card statement. **Settings** holds who gets the emails, which emails, and the company cards
- **Everyone's mileage:** set the rate per mile (the federal IRS business rate, 72.5¢ for 2026), filter by dates, person and paid or not, see totals per person, download a branded Excel file (summary plus every trip) and **Mark paid**. A paid trip is locked for the person who logged it
- Invite people and set their role, QuickBooks name, active status and whether their same-day entries are combined
- Manage clients (QuickBooks full names, contact name, email, phone, bill and ship addresses, properties, one-off or recurring), vendors (company, contact, email, phone, address, account number, 1099, notes), materials (units, prices, retire), services (QuickBooks Product/Service, who it's for, billable or not), and review new materials people typed in
- Update clients (with their contact details), vendors and services from QuickBooks export files, and materials from the Materials Price List

All Excel files use the official logo, the four brand colors and Montserrat.

**On phones:** people add it to their home screen from the website (see "Put the app on your phone" in the setup guide). It opens full screen with the Harmony icon and loads its screens even with weak signal. Saving still needs a connection.

## How it's built

- Plain HTML, CSS and JavaScript: no build step. GitHub Pages serves the files as they are.
- [Supabase](https://supabase.com) for sign-in and the Postgres database. Security rules in the database (not just the screens) make sure consultants only see and change their own time, and can't change it once it's in a QuickBooks file.
- [ExcelJS](https://github.com/exceljs/exceljs) for branded .xlsx files. Both libraries are saved in `vendor/` so the app doesn't depend on other websites.

| File | What's in it |
|---|---|
| `index.html` | The page |
| `css/app.css` | Brand colors, fonts and layout |
| `js/config.js` | Your Supabase address and key (the only file you need to edit) |
| `js/app.js` | The screens |
| `js/store.js` | Talks to the database (or to demo data in the browser) |
| `js/exports.js` | Excel downloads |
| `js/importers.js` | Reads QuickBooks and price list files for the list updates |
| `js/receipt-match.js` | Spots likely duplicate receipts |
| `supabase/01_schema.sql` | Database tables and security rules |
| `supabase/02_seed.sql` | Starting clients, materials and service types |
| `supabase/03_add_technician_role.sql` | Adds the Technician role |
| `supabase/04_quickbooks_lists_and_site_minimum.sql` | One-off customers, site minimum amount, services and materials from your files |
| `supabase/05_fix_access.sql` | Lets signed-in people reach the tables and makes sure there's an admin |
| `supabase/07_receipts.sql` | Receipts and bills, their photo folder, history and email settings |
| `supabase/08_time_clock.sql` | Clock in and out: punches, and the per-person on/off switch |
| `supabase/12_clock_logged.sql` | Clocked time not logged yet: hours saved per clock stretch, and Not work time |
| `supabase/09_admin_time.sql` | An "Admin - Name" client for each person, and the Admin - Harmony / Admin - Client services |
| `supabase/10_mileage.sql` | Mileage log: trips, the rate per mile, and paid trips locked |
| `supabase/11_receipt_splits.sql` | Split receipts between clients, and the note for invoicing |
| `supabase/13_quickbooks_contacts_and_vendors.sql` | Client email, phone, contact and addresses from QuickBooks, and the Vendors list |
| `supabase/14_combine_same_day.sql` | The per-person **Combine same day** switch |
| `supabase/15_combine_for_everyone.sql` | Turns **Combine same day** on for everyone, and for new people |
| `supabase/16_auto_clock_out.sql` | Forgotten clocks: a clock left running stops by itself after 12 hours (admins can change it on Time reports), and the person is asked for the real stop time |
| `supabase/functions/receipt-digest` | The 7 AM morning summary of yesterday's receipts |
| `supabase/functions/receipt-notify` | Emails each new receipt as it comes in (when turned on) |
| `harmony_time_tracker.html` | The original prototype, kept for reference |

## Not built yet

- Sending straight into QuickBooks (TT-21 asks for this; for now it's an import file). A direct link needs a QuickBooks developer app and a small server piece.
- Automatic nightly sync of the client list from QuickBooks (TT-05). For now, upload the QuickBooks Customer Contact List in Lists > Clients and the Vendor Contact List in Lists > Vendors.
- Saving entries with no signal and syncing later (TT-12)
- 6 PM reminders for people with no time logged (TT-23)
- Reading the vendor, amount and date off a receipt photo automatically (for now they're typed in)
