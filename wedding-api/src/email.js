/**
 * Sends email through Brevo's free plan (300 emails/day): https://www.brevo.com
 *
 * Secrets (wrangler secret put …):
 *   BREVO_API_KEY   — from Brevo › SMTP & API › API keys
 *   EMAIL_FROM      — a sender address you verified in Brevo
 *   EMAIL_REPLY_TO  — optional; where guest replies go
 *
 * Without BREVO_API_KEY (e.g. local dev) emails are logged instead of sent.
 *
 * recipients: [{ email, name, html, text }] — each gets its own rendered copy,
 * all in one API call (Brevo "messageVersions"), which keeps the Worker well
 * under the free plan's per-request subrequest limit.
 */
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const BATCH = 500;

export async function sendEmails(env, { subject, recipients }) {
  if (!recipients.length) return;

  if (!env.BREVO_API_KEY) {
    for (const r of recipients) console.log(`[email dry-run] to=${r.email} subject="${subject}"\n${r.text}`);
    return;
  }
  if (!env.EMAIL_FROM) throw new Error('EMAIL_FROM secret is not set');

  for (let i = 0; i < recipients.length; i += BATCH) {
    const chunk = recipients.slice(i, i + BATCH);
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: env.COUPLE_NAMES, email: env.EMAIL_FROM },
        ...(env.EMAIL_REPLY_TO ? { replyTo: { email: env.EMAIL_REPLY_TO } } : {}),
        subject,
        htmlContent: chunk[0].html,
        textContent: chunk[0].text,
        messageVersions: chunk.map(r => ({
          to: [{ email: r.email, name: r.name }],
          htmlContent: r.html,
          textContent: r.text,
        })),
      }),
    });
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
  }
}
