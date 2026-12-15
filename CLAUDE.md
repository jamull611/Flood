# Project: Adjuster Claim Tracker (repo "Flood")

A flood-insurance adjuster's claim tracker: claims list and follow-ups, route planner, photo labeling and photo
sheet, LiDAR sketch (iPad), contents list, AdStrat import. Owner: Josh. A second adjuster also uses it.
**This repository is public**: never commit names, addresses, phone numbers, emails, claim data, photos, keys or
secrets (not in code, tests, issues, commits or notes).

## Stack
- Web app: one file, `adjuster-claim-tracker.html` (plain JS, no build), plus `sw.js` (service worker),
  `manifest.webmanifest`, `icons/`. Hosted on GitHub Pages: https://jamull611.github.io/Flood/adjuster-claim-tracker.html
- Backend: Supabase (project ref `xvhhhhugwsoxytovhhbb`): Postgres with RLS, auth (email/password; open sign-ups
  are off, users are added in the dashboard), Edge Functions. The publishable key in the HTML is meant to be public.
- Android app: `android-app/` (Capacitor 8, loads the hosted page; native plugin TrackerNative: texting, trip
  tracking, saving files). Built by `.github/workflows/android.yml`, published as release `android-latest`.
- iPad/iPhone app: `ios-app/` (Capacitor 8 + Swift `ios-app/ios/App/App/TrackerNative.swift`: RoomPlan scanning,
  Pick walls, scan photos/video, flashlight, Pencil taps, saving files). `.github/workflows/ios.yml` builds on
  macOS and uploads to TestFlight (secrets APPSTORE_KEY_ID / APPSTORE_ISSUER_ID / APPSTORE_KEY_P8; team id in the
  workflow). Runs only when `ios-app/` changes.

## Commands
- Tests: `cd tests && npm install && npx playwright install chromium && node run.js` (all must pass;
  `node run.js sketch` runs files whose names contain "sketch"). Also run on GitHub after every push (Tests workflow).
- Also served by Cloudflare (Workers static assets) at https://claimtrackerapp.com (move in progress, see project
  files hosting/): Cloudflare runs `tools/build-site.sh` (copies ONLY site files to `site/`) and `wrangler.jsonc`.
  Add any new site file to that script.
- No build step for the web app: push to main and GitHub Pages serves it (devices may keep the old page up to
  ~10 minutes; Settings > About > Check for update).
- Edge Functions are deployed by hand in the Supabase dashboard (paste the file, Deploy). SQL files in
  `supabase/` are run by hand in the SQL Editor, in number order.

## Layout
- `adjuster-claim-tracker.html`: whole web app. Big blocks: state/save/sync (`window.cloudSync`), Today/Claims,
  route planner (`buildPlan`, `renderPlan`, `planMove`, `retimeDay`), On my way (`window.omw`), photos
  (`window.photos`), sketch + contents (`window.sketch`, `window.contents`), error reports (`window.errlog`).
- `supabase/`: `schema.sql`, numbered SQL files (2 backups, 3 reminders, 4 errors, 5 error-alert hook,
  6 entitlements, 7 adstrat access, 8 sign-up alert), `functions/` (photo-labels, photo-proxy, reminders, error-alert,
  delete-account, signup-alert).
- `tests/`: Playwright tests (`*.test.js`), `run.js`, `helpers/` (env paths, stand-in Supabase clients fake2/fake3,
  generated test photos). Test output goes to `tests/.out` (ignored).
- `notes/bug-watch.md`: rules for the "Flood bug watch" Claude routine (app errors become `app-error` issues).
- `claim-tracker-adstrat-extension/`, `adstrat-bookmark.js`, `bookmark.html`: AdStrat import.

## Rules
- Any change to the web page: bump `APP_VERSION` in the HTML and `CACHE` in `sw.js` to the same next number.
- Add or extend a test for each fix/feature; run the suite before pushing.
- Ask before changing the production Supabase schema or RLS policies; write a new numbered SQL file instead.
- Never commit `.env`, keys or secrets; refer to secrets by name (Edge Function secrets: ANTHROPIC_API_KEY,
  RESEND_API_KEY, ALERT_EMAIL, ALERT_SECRET, GITHUB_TOKEN).
- Sync compares the database's `server_at` cursor at microsecond precision (`usec`); don't go back to Date.parse.
- "Label with AI" is paid: the `entitlements` table (ai_labels) gates it in the function and the app.
- Explain things to Josh in plain language; he works mostly from his phone/iPad. Give SQL as files when long.
- Keep changes small and commit working states often (commit to main; this repo has no PR flow for Josh's work).

## Session workflow
- At the start of a session, HANDOFF.md is loaded automatically. Confirm the next step before coding.
- When the session gets long, a hook will suggest `/handoff`. Run it, then `/clear`.
- HANDOFF.md = current progress (rewritten every handoff). CLAUDE.md = permanent project facts only.
