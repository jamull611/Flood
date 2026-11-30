# Bug watch (Adjuster Claim Tracker)

Error reports from the app (crashes, sync failures, scan and photo-labeling failures) land in the Supabase table
`app_errors`. The `error-alert` Edge Function emails Josh and opens a GitHub issue labeled `app-error` here
(the same error again adds a comment to its open issue instead). A Claude routine, "Flood bug watch", starts when
such an issue is opened and follows this page. Josh reviews and merges every fix; nothing is merged automatically.

This repository is **public**: never put names, addresses, phone numbers, emails, claim numbers or photos in an issue,
comment, PR, commit or test. The issues only carry technical details; full reports stay in Supabase.

## Each run
1. List the open issues labeled `app-error` that don't have the label `checked`. If there are none, say
   "No new bug reports" and stop.
2. For each one, read the error, the stack and the comments (repeats), and find the cause in the code.
   The app is one file, `adjuster-claim-tracker.html`; the native parts are `android-app/` and `ios-app/`;
   Supabase functions and SQL are under `supabase/`. The README explains each feature.
   - **Not a real bug**: comment why, add `checked`, close it. Examples: an error from a tracker version older than a
     fix already on main (the issue shows the version; compare with `APP_VERSION`), a phone that briefly had a new
     page with an older cached one right after an update, a browser extension, no signal/offline, the user cancelling.
   - **A real bug you can fix**: branch from main, make the smallest fix, and:
     - bump `APP_VERSION` in adjuster-claim-tracker.html and `CACHE` in sw.js (same number) for any change to the page;
     - add or extend a test in `tests/` that fails without the fix, then run the whole suite:
       `cd tests && npm install && npx playwright install chromium && node run.js` (all must pass);
     - SQL changes go in a new numbered file under `supabase/` that Josh runs in the SQL Editor;
     - changes under `ios-app/` or `android-app/` build automatically on main (TestFlight / APK); say so in the PR.
     Open a PR titled "Fix: ..." with "Fixes #<issue>", a plain-language explanation of what was wrong and what
     changed, the test results, and any step Josh must do (SQL to run, app update). Comment on the issue with the PR
     link and add `checked`.
   - **Needs Josh** (an iPad/phone test, a decision, or the cause isn't clear): comment what you found and what you
     suggest, and add `checked` and `needs-josh`.
3. End with one line per issue: what it was and what you did. The routine sends Josh a notification.

## Changing it
The routine lives in Claude (Josh's routines). Its trigger is a GitHub event on jamull611/Flood: Issue opened,
label `app-error`. Ask Claude to change, pause or stop it. Issues are only opened while the `error-alert` function
is deployed with its `GITHUB_TOKEN` secret and the database webhook on `app_errors` exists (see the top of
supabase/functions/error-alert/index.ts).
