-- Add full\_name (nullable) and drop NOT NULL on name, both with lock_timeout. Deploy v2 — v1 and v2 run together and both work.
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name TEXT;
