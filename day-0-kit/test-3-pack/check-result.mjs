#!/usr/bin/env node
// Day-0 test 3 checker. Validates `structured_output` (marker, count, shape) from a
// `claude -p --output-format json` result, or from the `result` event of a stream-json run,
// and prints the row-3 observations. Never prints the result text, usage or the token.
//
//   node check-result.mjs --format json|stream-json --skill <SKILL.md> --input <input.md> <result-file>
//
// The marker is read from SKILL.md at check time: it exists only there (and the schema only
// requires a marker field), so a matching marker proves the output came from the skill's text.
// It does not prove the Skill tool ran (Read could open SKILL.md): in stream-json mode the
// checker also counts `Skill` tool_use blocks, and init lists the loaded skills.
// Exit 0 = a valid attempt; 1 = a failed attempt (INV-24: missing or wrong output counts as failed).

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function markerFromSkill(skillText) {
  const m = /`(DAY0-[0-9A-F]{6}-[0-9A-F]{6})`/.exec(skillText);
  if (!m) throw new Error('no marker in SKILL.md');
  return m[1];
}

export function titlesFromInput(inputText) {
  return inputText
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim());
}

function parseEvents(text, format) {
  if (format === 'json') {
    try {
      return { events: [JSON.parse(text.trim())], unparsed: 0 };
    } catch {
      return { events: [], unparsed: 1 };
    }
  }
  const events = [];
  let unparsed = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      unparsed += 1;
    }
  }
  return { events, unparsed };
}

/** Validates the structured output's marker, count and shape. Returns a list of failures (empty = pass). */
export function validateOutput(out, marker, titles) {
  const f = [];
  if (out === undefined || out === null) return ['structured_output missing'];
  if (typeof out !== 'object' || Array.isArray(out)) return ['structured_output is not an object'];
  const keys = Object.keys(out).sort().join(',');
  if (keys !== 'item_count,items,skill_marker') f.push(`unexpected keys [${keys}]`);
  if (out.skill_marker !== marker) f.push('wrong or missing skill_marker');
  if (!Number.isInteger(out.item_count)) f.push('item_count is not an integer');
  if (!Array.isArray(out.items)) {
    f.push('items is not an array');
  } else {
    if (out.item_count !== out.items.length) f.push('item_count does not match items');
    if (out.items.length !== titles.length) f.push(`expected ${titles.length} items, got ${out.items.length}`);
    out.items.forEach((it, i) => {
      if (!it || typeof it !== 'object' || Array.isArray(it) || Object.keys(it).join(',') !== 'title') {
        f.push(`item ${i + 1} has the wrong shape`);
      } else if (typeof it.title !== 'string' || it.title.trim() !== titles[i]) {
        f.push(`item ${i + 1} title differs from input.md`);
      }
    });
  }
  return f;
}

const names = (list) =>
  Array.isArray(list) ? list.map((x) => (typeof x === 'string' ? x : x && x.name ? x.name : '?')) : null;

/** Checks one run's output text. Returns { ok, lines } where lines are the printable observations. */
export function checkResult(text, format, { marker, titles }) {
  const { events, unparsed } = parseEvents(text, format);
  const result = [...events].reverse().find((e) => e && e.type === 'result') || null;
  const init = events.find((e) => e && e.type === 'system' && e.subtype === 'init') || null;
  const rateLimitEvents = events.filter((e) => e && e.type === 'rate_limit_event').length;
  const skillCalls = events
    .filter((e) => e && e.type === 'assistant' && e.message && Array.isArray(e.message.content))
    .flatMap((e) => e.message.content)
    .filter((b) => b && b.type === 'tool_use' && b.name === 'Skill').length;

  const lines = [];
  const say = (k, v) => lines.push(`${k}: ${v}`);
  say('format', format);
  say('events parsed', `${events.length}${unparsed ? ` (${unparsed} unparsable line(s))` : ''}`);
  say('result event', result ? 'present' : 'MISSING');
  say('is_error', result ? String(result.is_error) : 'n/a');
  say('subtype', result ? String(result.subtype) : 'n/a');
  say('num_turns', result && result.num_turns !== undefined ? String(result.num_turns) : 'n/a');
  if (result && result.api_error_status !== undefined && result.api_error_status !== null) {
    say('api_error_status', String(result.api_error_status));
  }
  if (result && result.is_error && typeof result.result === 'string') {
    // Only on an error: Claude's own error text (e.g. "Invalid API key"), credential-shaped strings redacted.
    say('error text', result.result.replace(/sk-ant-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 200));
  }
  say(
    'permission_denials',
    result && Array.isArray(result.permission_denials)
      ? `${result.permission_denials.length}${result.permission_denials.length ? ` (${[...new Set(result.permission_denials.map((d) => d && d.tool_name))].join(', ')})` : ''}`
      : 'n/a',
  );
  if (format === 'stream-json') {
    say('apiKeySource', init && init.apiKeySource !== undefined ? String(init.apiKeySource) : 'n/a (no init event)');
    say('init tools', init ? (names(init.tools) || []).join(', ') || '(none)' : 'n/a');
    say('init skills', init ? (names(init.skills) ? names(init.skills).join(', ') || '(none)' : 'field absent') : 'n/a');
    say('init lists day0-pack-reader as a slash command', init ? String((names(init.slash_commands) || []).includes('day0-pack-reader')) : 'n/a');
    say('rate_limit_event count', String(rateLimitEvents));
    say('Skill tool calls', String(skillCalls));
  } else {
    say('Skill tool calls', 'n/a in json');
    say('apiKeySource', result && result.apiKeySource !== undefined ? String(result.apiKeySource) : 'n/a in json (see the stream-json job)');
  }
  const out = result ? result.structured_output : undefined;
  say('structured_output', out === undefined || out === null ? 'MISSING' : 'present');

  const failures = [];
  if (!result) failures.push('no result event');
  else if (result.is_error) failures.push('is_error true');
  failures.push(...validateOutput(out, marker, titles));
  const ok = failures.length === 0;
  say('schema check (marker, count, shape)', ok ? 'pass' : `FAIL - ${failures.join('; ')}`);
  return { ok, lines };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function isMain() {
  // Compare real paths: a relative or symlinked argv[1] must still run the CLI, never exit 0 silently.
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const format = arg('--format');
  const skill = arg('--skill');
  const input = arg('--input');
  const file = process.argv[process.argv.length - 1];
  if (!['json', 'stream-json'].includes(format) || !skill || !input || !file || file.startsWith('--')) {
    process.stderr.write('usage: check-result.mjs --format json|stream-json --skill SKILL.md --input input.md RESULT_FILE\n');
    process.exit(2);
  }
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    text = '';
  }
  const { ok, lines } = checkResult(text, format, {
    marker: markerFromSkill(readFileSync(skill, 'utf8')),
    titles: titlesFromInput(readFileSync(input, 'utf8')),
  });
  for (const l of lines) process.stdout.write(l + '\n');
  process.exit(ok ? 0 : 1);
}
