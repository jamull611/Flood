#!/usr/bin/env node
// Session-length watcher for Claude Code.
// - SessionStart (startup/clear): loads HANDOFF.md into the new session automatically.
// - UserPromptSubmit: counts prompts, watches transcript size and compactions,
//   and nudges you to run /handoff + start fresh when the session gets long.
// - PreCompact: records that a compaction happened and tells the summarizer what to keep.
//
// Tune these to taste:
const PROMPT_WARN = 30;      // first nudge after this many prompts
const PROMPT_REPEAT = 10;    // nudge again every N prompts after that
const TRANSCRIPT_MB = 3;     // rough size proxy for a full context
const STATE_MAX_AGE_DAYS = 7;

const fs = require('fs');
const path = require('path');

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  try {
    main(JSON.parse(raw || '{}'));
  } catch (e) {
    // Never break your session because of this script.
    process.exit(0);
  }
});

function out(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function main(input) {
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const stateDir = path.join(root, '.claude', 'hooks', '.state');
  fs.mkdirSync(stateDir, { recursive: true });

  const sid = String(input.session_id || 'unknown').replace(/[^\w-]/g, '');
  const stateFile = path.join(stateDir, sid + '.json');
  let s = { prompts: 0, compactions: 0, lastWarnPrompt: 0, lastWarnCompactions: 0 };
  try { s = { ...s, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch {}
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(s));

  const ev = input.hook_event_name;

  if (ev === 'SessionStart') {
    cleanupOldState(stateDir);
    try { fs.unlinkSync(stateFile); } catch {}
    const handoff = path.join(root, 'HANDOFF.md');
    if (!fs.existsSync(handoff)) process.exit(0);
    const text = fs.readFileSync(handoff, 'utf8').slice(0, 9000);
    const age = ageText(fs.statSync(handoff).mtime);
    out({
      systemMessage: `📋 Loaded HANDOFF.md (updated ${age}).`,
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext:
          `HANDOFF.md from the previous session (updated ${age}). Treat it as the current state of work. ` +
          `In your first reply, briefly confirm where things stand and the next step before doing anything.\n\n` + text,
      },
    });
  }

  if (ev === 'PreCompact') {
    s.compactions += 1;
    save();
    // Plain stdout here becomes instructions for the compaction summary.
    process.stdout.write(
      'Preserve precisely: the current task, any half-finished changes and the files involved, ' +
        'decisions made and why, bugs found and fixes already tried, and the exact next step.'
    );
    process.exit(0);
  }

  if (ev === 'UserPromptSubmit') {
    const prompt = String(input.prompt || '').trim();
    if (prompt.startsWith('/handoff')) { save(); process.exit(0); }

    s.prompts += 1;
    const reasons = [];
    if (s.compactions > 0) reasons.push(`context has been compacted ${s.compactions}x`);
    if (s.prompts >= PROMPT_WARN) reasons.push(`${s.prompts} prompts this session`);
    try {
      const mb = fs.statSync(input.transcript_path).size / 1048576;
      if (mb >= TRANSCRIPT_MB) reasons.push(`transcript is ${mb.toFixed(1)} MB`);
    } catch {}

    const newCompaction = s.compactions > s.lastWarnCompactions;
    const dueAgain = s.lastWarnPrompt === 0 || s.prompts - s.lastWarnPrompt >= PROMPT_REPEAT;
    if (reasons.length && (newCompaction || dueAgain)) {
      s.lastWarnPrompt = s.prompts;
      s.lastWarnCompactions = s.compactions;
      save();
      const why = reasons.join(', ');
      out({
        systemMessage: `⚠️ Session getting long (${why}). When this task is done: /handoff, then /clear.`,
        hookSpecificOutput: {
          hookEventName: 'UserPromptSubmit',
          additionalContext:
            `Session-length notice (${why}). Finish the user's current request normally. ` +
            `If you reach a natural stopping point, end your reply with one short line recommending ` +
            `they run /handoff and then /clear to start a fresh session. Do not stop mid-task for this.`,
        },
      });
    }
    save();
    process.exit(0);
  }

  process.exit(0);
}

function ageText(date) {
  const mins = Math.round((Date.now() - date.getTime()) / 60000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

function cleanupOldState(dir) {
  const cutoff = Date.now() - STATE_MAX_AGE_DAYS * 86400000;
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    try { if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p); } catch {}
  }
}
