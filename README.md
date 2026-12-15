# Naturub Lab – Test Results App

Web + mobile app for the Naturub Accessories Egypt laboratory. Technicians receive samples
(Sample Room, Production, Extra Duty – Sample, Extra Duty – Production, Tape Setting),
enter test results on a phone or PC, and the Head of the Laboratory approves the report.
The approved report prints in the lab's ETL:001 report format.

## Files

| File | What it is |
|---|---|
| `index.html` | The page that loads the app |
| `app.js` | The app (screens, PASS/FAIL logic, saving) |
| `templates.js` | **Buyer report formats & requirements** – edit here to change a requirement |
| `config.js` | **Your Supabase URL and key** – fill in once |
| `styles.css` | Look and layout (phone + desktop + print) |
| `supabase/schema.sql` | Database: run once in Supabase SQL Editor |
| `sw.js`, `manifest.webmanifest`, `icons/` | Lets phones install the app on the home screen |

## Quick start

1. Supabase: create a project → SQL Editor → paste `supabase/schema.sql` → Run.
2. Put the Project URL and anon/publishable key into `config.js`.
3. GitHub: upload these files to a repository → Settings → Pages → Deploy from branch `main` / root.
4. Supabase → Authentication → Users → Add user for each person; set roles on the app's **Users** page.

With `config.js` empty, the app runs in **demo mode** (data stays in the browser).

## Roles

- **Technician** – receives samples, enters results
- **Lab Supervisor** – as technician + submits the report for approval ("Tested by")
- **Head of Laboratory** – approves or returns reports ("Approved by")
- **Admin** – everything + manages users; can re-open an approved report
