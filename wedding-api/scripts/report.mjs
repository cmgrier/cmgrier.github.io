#!/usr/bin/env node
/**
 * Prints an RSVP summary and writes rsvps.csv (one row per guest) for spreadsheets.
 *
 *   npm run report:remote   # the real database
 *   npm run report          # the local dev database
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const where = process.argv.includes('--remote') ? '--remote' : '--local';
const query = `
  SELECT h.name AS household, h.code, g.name AS guest, g.attending, g.meal,
         h.dietary, h.message, h.email, h.opt_email, h.phone, h.opt_sms, h.responded_at, h.updated_at
  FROM households h JOIN guests g ON g.household_code = h.code
  ORDER BY h.name, g.sort, g.id`;

const raw = execFileSync('npx', ['wrangler', 'd1', 'execute', 'wedding', where, '--json', '--command', query], { encoding: 'utf8' });
const rows = JSON.parse(raw)[0].results;

const yes = rows.filter(r => r.attending === 1);
const no = rows.filter(r => r.attending === 0);
const pending = rows.filter(r => r.attending === null);
const households = new Set(rows.map(r => r.code));
const responded = new Set(rows.filter(r => r.responded_at).map(r => r.code));
const meals = yes.reduce((m, r) => ({ ...m, [r.meal || '(none)']: (m[r.meal || '(none)'] || 0) + 1 }), {});

console.log(`Households: ${responded.size}/${households.size} responded`);
console.log(`Guests:     ${yes.length} yes · ${no.length} no · ${pending.length} awaiting`);
console.log(`Meals:      ${Object.entries(meals).map(([k, v]) => `${k} ${v}`).join(' · ') || '—'}`);
const notes = rows.filter((r, i) => (r.dietary || r.message) && rows.findIndex(x => x.code === r.code) === i);
for (const r of notes) console.log(`  ${r.household}: ${[r.dietary && `dietary: ${r.dietary}`, r.message && `note: ${r.message}`].filter(Boolean).join(' | ')}`);

const cols = ['household', 'code', 'guest', 'attending', 'meal', 'dietary', 'message', 'email', 'opt_email', 'phone', 'opt_sms', 'responded_at', 'updated_at'];
const cell = v => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fmt = r => ({ ...r, attending: r.attending === null ? '' : r.attending ? 'yes' : 'no', opt_email: r.opt_email ? 'yes' : '', opt_sms: r.opt_sms ? 'yes' : '' });
writeFileSync('rsvps.csv', [cols.join(','), ...rows.map(r => cols.map(c => cell(fmt(r)[c])).join(','))].join('\n') + '\n');
console.log('\nWrote rsvps.csv');
