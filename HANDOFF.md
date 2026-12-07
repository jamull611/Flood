## Last updated
2026-12-07: long build session (sketch, planner, sync fix, tests, error alerts, paid labeling); installed this handoff kit.

## Done this session
- Sketch (tracker v33–v55): LiDAR scan with guidance (live map, gaps, flashlight), Pick walls, scan photos/video,
  move/turn/join rooms at a door (round targets, door-to-wall), wall snapping, Xactimate-style wall and door panels
  (length, move, split, missing wall, sizes), corner remove, Square up, furniture squared, zoom (pinch/buttons/Ctrl),
  missing-wall dashes, inside walls kept, ＋ Add a room by size (no iPad needed), Safari-on-iPad note.
- Contents list from scans (water-line damage), CSV export.
- Route planner: drag stops to reorder or move days, Move… menu (another date window, On hold), Best order.
- Sync: fixed the stall on big claim lists (microsecond cursor); a sync that can't settle reports a problem;
  "Not syncing" banner; Settings > Check sync. iOS builds 1–12 on TestFlight.
- Tests: 29 files in `tests/`, run on GitHub (Tests workflow); all passing.
- Error reports: `app_errors` table, `error-alert` function emails Josh (Resend, 1 per 15 min) and opens scrubbed
  `app-error` issues; "Flood bug watch" routine (Josh's, Sonnet, GitHub trigger) closes/fixes/flags them. Tested end to end.
- Label with AI limited to `entitlements.ai_labels` (Josh only); app shows "(paid plan)" to others (v55).

## In progress
- Josh still has to deploy the updated `supabase/functions/photo-labels/index.ts` (server-side paid check).
  Steps 1–2 (6-entitlements.sql, his own entitlement row) are done.

## Known issues
- One test file failed once in a full run and passed on rerun (not identified); watch the Tests workflow.
- Error-alert email only reaches the Resend account address (free plan); ALERT_EMAIL is lowercased in code.
- Routines made by Claude's create_trigger can't attach repos/GitHub triggers; Josh creates routines in the UI.
- Repo is public; going private needs another host for the site (GitHub Pages on private = paid plan). On hold.

## Decisions
- Keep repo public for now (cost); issues/notes carry no personal data.
- Bug-watch routines run on Sonnet (Opus needed usage credits).
- iPad app first for store publishing; Google Play needs texting changed (SEND_SMS not allowed) and a 12-tester/14-day closed test.

## Next step
Ask Josh whether to start App Store publishing prep: privacy policy page, in-app "Delete my account", reviewer demo
account, App Store description and review notes (he was asked and hasn't answered). Also remind him to deploy the
photo-labels function.
