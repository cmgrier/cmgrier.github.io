/**
 * Email content. Edit the dates and wording here.
 *
 * REMINDERS are sent by the daily cron on (or up to 3 days after) `sendOn`, once per household.
 *   audience 'attending'     — opted in to email and at least one guest is coming
 *   audience 'not_responded' — hasn't RSVP'd yet and you imported an email for them
 */
export const REMINDERS = [
  {
    id: 'rsvp-nudge',
    sendOn: '2027-07-18',
    audience: 'not_responded',
    subject: 'A gentle reminder to RSVP',
    render: (env, h) => email(env, h, [
      `We haven't received your RSVP yet and would love to know if you can make it.`,
      `Please respond by August 1 — it only takes a minute.`,
    ], 'RSVP now'),
  },
  {
    id: 'one-month',
    sendOn: '2027-08-18',
    audience: 'attending',
    subject: 'One month to go!',
    render: (env, h) => email(env, h, [
      `We're one month out and can't wait to celebrate with you.`,
      `If you haven't booked a room yet, the hotel block details are on the website.`,
    ], 'Wedding details'),
  },
  {
    id: 'one-week',
    sendOn: '2027-09-11',
    audience: 'attending',
    subject: 'One week until the wedding',
    render: (env, h) => email(env, h, [
      `The big day is one week away! Here's a quick refresher on the plan.`,
      `Ceremony starts at 4:00 PM — please arrive by 3:30. Dress code is garden formal.`,
    ], 'See the schedule'),
  },
  {
    id: 'day-before',
    sendOn: '2027-09-17',
    audience: 'attending',
    subject: 'See you tomorrow!',
    render: (env, h) => email(env, h, [
      `Tomorrow's the day! Ceremony at 4:00 PM, guests arrive from 3:30.`,
      `The ceremony is on grass, so plan your shoes accordingly. Safe travels!`,
    ], 'Directions & schedule'),
  },
];

/** Sent to the guest after they RSVP (if they opted in to email). */
export function confirmationEmail(env, rsvp) {
  const coming = rsvp.guests.filter(g => g.attending);
  const lines = rsvp.guests.map(g => `${g.name}: ${g.attending ? `attending${g.meal ? ` (${g.meal})` : ''}` : 'not attending'}`);
  const intro = coming.length
    ? `Thank you for your RSVP — we can't wait to celebrate with you!`
    : `Thank you for letting us know. We'll miss you!`;
  const out = email(env, { code: rsvp.code, name: rsvp.household }, [intro, 'Here is what we have:', ...lines,
    'You can change your response any time before the deadline using the link below.'], 'View or change your RSVP');
  return { subject: rsvp.firstTime ? 'We got your RSVP!' : 'Your RSVP was updated', ...out };
}

/** Sent to you (NOTIFY_EMAIL) on every RSVP. */
export function coupleNotification(env, rsvp) {
  const coming = rsvp.guests.filter(g => g.attending).length;
  const lines = [
    `${rsvp.household} ${rsvp.firstTime ? 'responded' : 'updated their RSVP'}: ${coming} of ${rsvp.guests.length} attending.`,
    ...rsvp.guests.map(g => `• ${g.name}: ${g.attending ? `yes${g.meal ? ` — ${g.meal}` : ''}` : 'no'}`),
    rsvp.dietary && `Dietary: ${rsvp.dietary}`,
    rsvp.message && `Note: ${rsvp.message}`,
    `Reminders: ${[rsvp.optEmail && `email (${rsvp.email})`, rsvp.optSms && `text (${rsvp.phone})`].filter(Boolean).join(', ') || 'none'}`,
  ].filter(Boolean);
  return {
    subject: `RSVP: ${rsvp.household} (${coming}/${rsvp.guests.length})`,
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;line-height:1.5">${lines.map(l => `<p style="margin:4px 0">${esc(l)}</p>`).join('')}</div>`,
  };
}

/* Shared layout: greeting, paragraphs, a button linking to the guest's personal RSVP page. */
function email(env, household, paragraphs, buttonLabel) {
  const link = `${env.SITE_URL}?invite=${encodeURIComponent(household.code)}#rsvp`;
  const text = [`Hi ${household.name},`, '', ...paragraphs, '', `${buttonLabel}: ${link}`, '', `With love,`, env.COUPLE_NAMES].join('\n');
  const html = `
<div style="background:#faf7f2;padding:32px 16px;font-family:Georgia,serif;color:#2b2a27">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3dccf;border-radius:10px;padding:32px">
    <p style="font-size:22px;margin:0 0 16px">${esc(env.COUPLE_NAMES)}</p>
    <p>Hi ${esc(household.name)},</p>
    ${paragraphs.map(p => `<p style="line-height:1.6">${esc(p)}</p>`).join('\n    ')}
    <p style="margin:28px 0">
      <a href="${esc(link)}" style="background:#6b7f5e;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-family:sans-serif;font-size:14px;letter-spacing:1px">${esc(buttonLabel)}</a>
    </p>
    <p>With love,<br>${esc(env.COUPLE_NAMES)}</p>
  </div>
</div>`;
  return { html, text };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
