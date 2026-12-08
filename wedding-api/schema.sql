-- Run once per database: npm run db:init (local) / npm run db:init:remote
CREATE TABLE IF NOT EXISTS households (
  code          TEXT PRIMARY KEY,            -- invite code, e.g. K7MP2QXA
  name          TEXT NOT NULL,               -- "The Smith Family"
  email         TEXT NOT NULL DEFAULT '',
  phone         TEXT NOT NULL DEFAULT '',
  opt_email     INTEGER NOT NULL DEFAULT 0,  -- wants email reminders
  opt_sms       INTEGER NOT NULL DEFAULT 0,  -- wants text reminders (stored only; sending SMS costs money)
  dietary       TEXT NOT NULL DEFAULT '',
  message       TEXT NOT NULL DEFAULT '',
  responded_at  TEXT,                        -- first RSVP time (NULL = hasn't responded)
  updated_at    TEXT
);

CREATE TABLE IF NOT EXISTS guests (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  household_code  TEXT NOT NULL REFERENCES households(code) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  sort            INTEGER NOT NULL DEFAULT 0,
  attending       INTEGER,                   -- NULL = no answer, 1 = yes, 0 = no
  meal            TEXT NOT NULL DEFAULT '',
  UNIQUE (household_code, name)
);
CREATE INDEX IF NOT EXISTS guests_household ON guests(household_code);

CREATE TABLE IF NOT EXISTS reminders_sent (
  reminder_id     TEXT NOT NULL,
  household_code  TEXT NOT NULL,
  sent_at         TEXT NOT NULL,
  PRIMARY KEY (reminder_id, household_code)
);
