# Wedding RSVP API

A Cloudflare Worker with a D1 database that stores RSVPs for the site in `../wedding/` and emails reminders. It runs entirely on free plans: Cloudflare Workers Free, D1 Free and Brevo Free.

- `GET /rsvp?code=…` returns a household's invitation and saved answers.
- `POST /rsvp` saves answers, then emails a confirmation to the guest (if they opted in) and a notification to you.
- A daily cron sends the reminder emails defined in `src/reminders.js`.

> **This repo is public.** Your guest list (`guests.csv`), invite links and RSVP exports are git-ignored, and email addresses are stored as Worker secrets. Keep it that way.

## One-time setup

You need Node 18+ and a free Cloudflare account.

```sh
cd wedding-api
npm install
npx wrangler login                 # opens a browser to authorize your Cloudflare account
npx wrangler d1 create wedding     # copy the database_id it prints into wrangler.jsonc
npm run db:init:remote             # creates the tables
```

### Email (Brevo, free: 300 emails a day)

1. Sign up at brevo.com. Under **Senders, domains & dedicated IPs**, add and verify the address you want to send from.
2. Under **SMTP & API → API keys**, create a key.
3. Store everything as secrets:

```sh
npx wrangler secret put BREVO_API_KEY
npx wrangler secret put EMAIL_FROM        # the verified sender address
npx wrangler secret put EMAIL_REPLY_TO    # optional: where guest replies go
npx wrangler secret put NOTIFY_EMAIL      # optional: where you get notified of each RSVP
```

Without a domain of your own, Brevo may swap the "from" address for one of theirs. Your names still show as the sender, and replies still go to `EMAIL_REPLY_TO`. If you buy a domain later, authenticate it in Brevo to fix this.

### Deploy

```sh
npm run deploy
```

The deploy prints a URL like `https://wedding-api.<your-subdomain>.workers.dev`. Put it in `../wedding/index.html` as `CONFIG.apiBase`, then commit. If the site isn't served from `https://cmgrier.github.io`, update `ALLOWED_ORIGINS` in `wrangler.jsonc` and deploy again.

## Guest list

```sh
cp guests.example.csv guests.csv   # then fill it in (Google Sheets → Download as CSV works)
npm run guests:build               # assigns invite codes and writes guests.sql + invite-links.csv
npm run guests:load:remote         # loads into the real database
```

| column | example | notes |
|---|---|---|
| `household` | `The Smith Family` | how the invitation is addressed |
| `guests` | `Jordan Smith;Plus One` | names separated by `;` |
| `email` | `jordan@example.com` | optional; used for the "please RSVP" nudge |
| `code` | *(blank)* | generated for you and saved back into `guests.csv` |

`invite-links.csv` has each household's personal link (`…/wedding/?invite=K7MP2QXA`). You can put it on a QR code or send it by text. Codes are 8 random characters, so they can't be guessed.

Re-running after adding people is safe. Existing households keep their codes and answers.

To remove someone:

```sh
npx wrangler d1 execute wedding --remote --command "DELETE FROM guests WHERE name = 'Plus One' AND household_code = 'K7MP2QXA'"
npx wrangler d1 execute wedding --remote --command "DELETE FROM households WHERE code = 'K7MP2QXA'"   # whole household, including its guests
```

## Checking RSVPs

```sh
npm run report:remote    # prints totals and meal counts, and writes rsvps.csv
```

You can also browse the tables in the Cloudflare dashboard under **Storage & Databases → D1 → wedding**.

## Reminders

Edit the dates and wording in `src/reminders.js`, then run `npm run deploy`. Each reminder goes out once per household, on its `sendOn` date or up to 3 days after if a run was missed.

- `attending` reminders go to households that opted in to email and have someone coming.
- `not_responded` reminders go to households that haven't RSVP'd and have an email in `guests.csv`.

Guests can also opt in to text reminders. Their numbers are saved, but sending texts costs money (for example, Twilio charges about 1¢ a text plus a one-time US registration of about $20), so nothing sends them yet. Run `npm run report:remote` to see who opted in.

## Local development

```sh
cp guests.example.csv guests.csv
npm run db:init && npm run guests:build && npm run guests:load
echo 'ALLOWED_ORIGINS="http://localhost:8000"' > .dev.vars
npm run dev                         # API on http://localhost:8787; emails are logged, not sent
```

For the site, temporarily set `apiBase: 'http://localhost:8787'` and serve `../wedding` with `python3 -m http.server 8000`.
