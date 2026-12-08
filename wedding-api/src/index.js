/**
 * Wedding RSVP API — Cloudflare Worker + D1.
 *
 *   GET  /rsvp?code=ABC   -> the household's invitation and any saved answers
 *   POST /rsvp            -> save answers (JSON body, see validateRsvp)
 *   GET  /health          -> { ok: true }
 *
 * A daily cron (wrangler.jsonc) sends reminder emails defined in reminders.js.
 */
import { REMINDERS, confirmationEmail, coupleNotification } from './reminders.js';
import { sendEmails } from './email.js';

const CODE_RE = /^[A-Z0-9]{4,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REMINDER_GRACE_DAYS = 3; // if a cron run is missed, still send up to this many days late

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    let res;
    try {
      if (url.pathname === '/rsvp' && request.method === 'GET') res = await getRsvp(url, env);
      else if (url.pathname === '/rsvp' && request.method === 'POST') res = await postRsvp(request, env, ctx);
      else if (url.pathname === '/health') res = json({ ok: true });
      else res = json({ error: 'not_found' }, 404);
    } catch (err) {
      console.error('request failed', err);
      res = json({ error: 'server_error', message: 'Something went wrong on our end. Please try again.' }, 500);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runReminders(env, new Date(controller.scheduledTime)));
  },
};

/* ---------------------------------------------------------------- RSVP */

async function getRsvp(url, env) {
  const code = normCode(url.searchParams.get('code'));
  if (!code) return json({ error: 'not_found' }, 404);

  const h = await env.DB.prepare('SELECT * FROM households WHERE code = ?').bind(code).first();
  if (!h) return json({ error: 'not_found' }, 404);
  const { results } = await env.DB
    .prepare('SELECT id, name, attending, meal FROM guests WHERE household_code = ? ORDER BY sort, id')
    .bind(code).all();

  return json({
    code,
    household: h.name,
    guests: results.map(g => ({
      id: g.id,
      name: g.name,
      attending: g.attending === null ? null : g.attending === 1,
      meal: g.meal,
    })),
    dietary: h.dietary,
    message: h.message,
    email: h.email,
    phone: h.phone,
    optEmail: h.opt_email === 1,
    optSms: h.opt_sms === 1,
    responded: h.responded_at !== null,
    meals: meals(env),
  });
}

async function postRsvp(request, env, ctx) {
  let body;
  try { body = await request.json(); } catch { return bad('invalid_json', 'Invalid request.'); }

  const code = normCode(body?.code);
  const h = code && await env.DB.prepare('SELECT * FROM households WHERE code = ?').bind(code).first();
  if (!h) return json({ error: 'not_found', message: "We couldn't find that invitation." }, 404);

  const { results: dbGuests } = await env.DB
    .prepare('SELECT id, name FROM guests WHERE household_code = ? ORDER BY sort, id').bind(code).all();

  const v = validateRsvp(body, dbGuests, meals(env), h);
  if (v.error) return bad(v.error, v.message);

  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE households
        SET email = ?, phone = ?, opt_email = ?, opt_sms = ?, dietary = ?, message = ?,
            responded_at = COALESCE(responded_at, ?), updated_at = ?
        WHERE code = ?`)
      .bind(v.email, v.phone, v.optEmail ? 1 : 0, v.optSms ? 1 : 0, v.dietary, v.message, now, now, code),
    ...v.guests.map(g => env.DB
      .prepare('UPDATE guests SET attending = ?, meal = ? WHERE id = ? AND household_code = ?')
      .bind(g.attending ? 1 : 0, g.meal, g.id, code)),
  ]);

  // Emails go out after the response is sent; a failure here never fails the RSVP.
  const rsvp = { code, household: h.name, ...v, firstTime: h.responded_at === null };
  ctx.waitUntil(sendRsvpEmails(env, rsvp).catch(err => console.error('rsvp email failed', err)));

  return json({ ok: true });
}

function validateRsvp(body, dbGuests, mealList, h) {
  const submitted = Array.isArray(body.guests) ? body.guests : [];
  const byId = new Map(submitted.map(g => [Number(g?.id), g]));
  const guests = [];
  for (const g of dbGuests) {
    const s = byId.get(g.id);
    if (!s || typeof s.attending !== 'boolean') {
      return { error: 'missing_guest', message: `Please let us know whether ${g.name} can make it.` };
    }
    let meal = '';
    if (s.attending && mealList.length) {
      meal = str(s.meal, 50);
      if (!mealList.includes(meal)) return { error: 'invalid_meal', message: `Please choose a dinner option for ${g.name}.` };
    }
    guests.push({ id: g.id, name: g.name, attending: s.attending, meal });
  }

  const optEmail = body.optEmail === true;
  const optSms = body.optSms === true;
  const email = str(body.email, 254) || h.email; // keep an email you imported if they leave it blank
  const phone = str(body.phone, 30) || h.phone;
  if (optEmail && !EMAIL_RE.test(email)) return { error: 'invalid_email', message: 'Please enter a valid email address.' };
  const digits = phone.replace(/\D/g, '');
  if (optSms && (digits.length < 10 || digits.length > 15)) return { error: 'invalid_phone', message: 'Please enter a valid phone number.' };

  return {
    guests,
    optEmail, optSms, email, phone,
    dietary: str(body.dietary, 500),
    message: str(body.message, 2000),
  };
}

async function sendRsvpEmails(env, rsvp) {
  if (rsvp.optEmail && rsvp.email) {
    const c = confirmationEmail(env, rsvp);
    await sendEmails(env, { subject: c.subject, recipients: [{ email: rsvp.email, name: rsvp.household, html: c.html, text: c.text }] });
  }
  if (env.NOTIFY_EMAIL) {
    const n = coupleNotification(env, rsvp);
    await sendEmails(env, { subject: n.subject, recipients: [{ email: env.NOTIFY_EMAIL, name: env.COUPLE_NAMES, html: n.html, text: n.text }] });
  }
}

/* ----------------------------------------------------------- Reminders */

const AUDIENCE_SQL = {
  // Households who opted in to email and have at least one guest coming.
  attending: `
    SELECT h.code, h.name, h.email FROM households h
    WHERE h.opt_email = 1 AND h.email <> ''
      AND EXISTS (SELECT 1 FROM guests g WHERE g.household_code = h.code AND g.attending = 1)
      AND NOT EXISTS (SELECT 1 FROM reminders_sent s WHERE s.reminder_id = ?1 AND s.household_code = h.code)
    LIMIT ?2`,
  // Households you imported an email for who haven't responded yet.
  not_responded: `
    SELECT h.code, h.name, h.email FROM households h
    WHERE h.responded_at IS NULL AND h.email <> ''
      AND NOT EXISTS (SELECT 1 FROM reminders_sent s WHERE s.reminder_id = ?1 AND s.household_code = h.code)
    LIMIT ?2`,
};

export async function runReminders(env, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  let budget = Number(env.DAILY_EMAIL_CAP || 250); // Brevo's free plan allows 300/day
  const summary = [];

  for (const r of REMINDERS) {
    if (budget <= 0) break;
    if (today < r.sendOn || today > addDays(r.sendOn, REMINDER_GRACE_DAYS)) continue;

    const { results } = await env.DB.prepare(AUDIENCE_SQL[r.audience]).bind(r.id, budget).all();
    if (!results.length) continue;

    const recipients = results.map(h => ({ email: h.email, name: h.name, ...r.render(env, h) }));
    await sendEmails(env, { subject: r.subject, recipients });

    const sentAt = new Date().toISOString();
    await env.DB.batch(results.map(h => env.DB
      .prepare('INSERT OR IGNORE INTO reminders_sent (reminder_id, household_code, sent_at) VALUES (?, ?, ?)')
      .bind(r.id, h.code, sentAt)));

    budget -= results.length;
    summary.push(`${r.id}: ${results.length}`);
  }
  console.log(`reminders ${today}:`, summary.length ? summary.join(', ') : 'none due');
  return summary;
}

/* ------------------------------------------------------------- Helpers */

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !(allowed.includes(origin) || allowed.includes('*'))) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function meals(env) {
  return String(env.MEALS || '').split(',').map(s => s.trim()).filter(Boolean);
}

function normCode(v) {
  const code = String(v ?? '').trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

function str(v, max) {
  return String(v ?? '').trim().slice(0, max);
}

function addDays(isoDate, n) {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function bad(error, message) {
  return json({ error, message }, 400);
}
