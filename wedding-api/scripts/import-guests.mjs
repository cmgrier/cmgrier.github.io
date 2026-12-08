#!/usr/bin/env node
/**
 * Turns your guest list CSV into SQL for D1, and gives every household an invite code.
 *
 *   npm run guests:build          # reads guests.csv, writes guests.sql + invite-links.csv
 *   npm run guests:load           # loads into the local dev database
 *   npm run guests:load:remote    # loads into the real database
 *
 * guests.csv columns (see guests.example.csv):
 *   household  — how the invite is addressed, e.g. "The Smith Family"
 *   guests     — names separated by ";", e.g. "Jordan Smith;Plus One"
 *   email      — optional; used for the "please RSVP" nudge
 *   code       — leave blank; generated codes are written back into guests.csv
 *
 * Safe to re-run after adding people: existing households keep their code and answers.
 * (Removing a guest or household is done by hand — see README.)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';

const input = process.argv[2] || 'guests.csv';
const SITE_URL = process.env.SITE_URL || 'https://cmgrier.github.io/wedding/';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const CODE_LEN = 8;

const rows = parseCsv(readFileSync(input, 'utf8'));
const header = rows.shift().map(h => h.trim().toLowerCase());
const col = name => header.indexOf(name);
if (col('household') < 0 || col('guests') < 0) {
  console.error('guests.csv needs at least "household" and "guests" columns.');
  process.exit(1);
}
if (col('email') < 0) header.push('email');
if (col('code') < 0) header.push('code');

const used = new Set(rows.map(r => (r[col('code')] || '').trim().toUpperCase()).filter(Boolean));
const newCode = () => {
  let c;
  do { c = Array.from({ length: CODE_LEN }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); } while (used.has(c));
  used.add(c);
  return c;
};

const sql = [];
const links = [['household', 'code', 'link']];
let guestCount = 0;

for (const r of rows) {
  while (r.length < header.length) r.push('');
  const household = r[col('household')].trim();
  const names = r[col('guests')].split(';').map(s => s.trim()).filter(Boolean);
  if (!household || !names.length) continue;
  const email = r[col('email')].trim();
  const code = (r[col('code')].trim().toUpperCase()) || newCode();
  r[col('code')] = code;

  sql.push(`INSERT INTO households (code, name, email) VALUES (${q(code)}, ${q(household)}, ${q(email)})
  ON CONFLICT(code) DO UPDATE SET name = excluded.name,
    email = CASE WHEN households.email = '' THEN excluded.email ELSE households.email END;`);
  names.forEach((name, i) => {
    sql.push(`INSERT INTO guests (household_code, name, sort) VALUES (${q(code)}, ${q(name)}, ${i})
  ON CONFLICT(household_code, name) DO UPDATE SET sort = excluded.sort;`);
  });
  links.push([household, code, `${SITE_URL}?invite=${code}`]);
  guestCount += names.length;
}

writeFileSync('guests.sql', sql.join('\n') + '\n');
writeFileSync('invite-links.csv', links.map(toCsvRow).join('\n') + '\n');
writeFileSync(input, [header, ...rows].map(toCsvRow).join('\n') + '\n'); // save codes back

console.log(`${links.length - 1} households, ${guestCount} guests.`);
console.log('Wrote guests.sql (load with npm run guests:load[:remote]) and invite-links.csv (personal links to share).');

/* ---------- tiny CSV helpers (handles quotes, commas and newlines in fields) ---------- */
function parseCsv(text) {
  const out = []; let row = []; let field = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQ = false;
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f.trim())) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim())) out.push(row);
  return out;
}
function toCsvRow(cells) {
  return cells.map(c => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',');
}
function q(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}
