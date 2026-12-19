CREATE TABLE IF NOT EXISTS waitlist (
  email  TEXT NOT NULL,
  plan   TEXT NOT NULL,
  people INTEGER NOT NULL DEFAULT 1,
  joined TEXT NOT NULL,
  PRIMARY KEY (email, plan)
);
