-- schema.sql - the server's one database file (data/geofence.db, SQLite).
-- Everything people share is an "item" in a "set" (a map square, the zone list, a zone's
-- profiles). Paid things have their own tables: only the server writes them.

PRAGMA journal_mode = WAL;     -- readers never wait for the writer
PRAGMA synchronous = NORMAL;   -- safe with WAL, much faster
PRAGMA foreign_keys = OFF;
PRAGMA temp_store = MEMORY;  -- no temporary files outside data/ (the sandbox allows only this folder)

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  val INTEGER NOT NULL
);
INSERT OR IGNORE INTO meta (k, val) VALUES ('version', 0);   -- goes up on every change

-- posts, zones, members. json = the item exactly as the app gets it
CREATE TABLE IF NOT EXISTS items (
  set_name TEXT NOT NULL,       -- 'a:701,1635' (posts in a map square) / 'zones' / 'm:<zone id>'
  id TEXT NOT NULL,             -- post id / zone id / member key
  kind TEXT NOT NULL,           -- pixel icon zone / profile-zone / member
  author TEXT NOT NULL,         -- signing key of whoever made it
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,     -- ms; 9007199254740991 = until they leave
  v INTEGER NOT NULL,           -- the version number when it last changed (sync compares these)
  json TEXT NOT NULL,
  PRIMARY KEY (set_name, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS items_expires ON items (expires);
CREATE INDEX IF NOT EXISTS items_id ON items (id);
CREATE INDEX IF NOT EXISTS items_author ON items (author, kind);

-- deleted before their time: so the same post can't be sent again until it would have run out
CREATE TABLE IF NOT EXISTS deleted (
  id TEXT PRIMARY KEY,
  until INTEGER NOT NULL
) WITHOUT ROWID;

-- the newest signed time seen per person (join / leave), so an old join can't be replayed
CREATE TABLE IF NOT EXISTS key_times (
  key TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL
) WITHOUT ROWID;

-- ======================= PAID: written only by app/paid/ =======================
-- paid accounts (TEST sign-in for now; Google sign-in in Phase 5)
CREATE TABLE IF NOT EXISTS paid_accounts (
  key TEXT PRIMARY KEY,         -- the person's signing key
  signed_in INTEGER NOT NULL,
  until INTEGER NOT NULL,       -- signed_in + 24 h, or 9007199254740991 once they buy something
  bought INTEGER,               -- first purchase, or NULL
  test INTEGER NOT NULL
) WITHOUT ROWID;

-- one row per paid ad (icon / zone image): the server's stamp is what makes it paid
CREATE TABLE IF NOT EXISTS paid_ads (
  post_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  cents INTEGER NOT NULL,
  at INTEGER NOT NULL,
  buyer TEXT NOT NULL,
  test INTEGER NOT NULL,
  payment TEXT NOT NULL,        -- 'test_...' now; the Stripe payment id in Phase 5
  sig TEXT NOT NULL             -- the server's signature over the stamp text
) WITHOUT ROWID;

-- ======================= P2P: the mailbox (app/p2p/mailbox.c) =======================
-- chat messages and pokes for people who weren't reachable directly. Encrypted on the phone:
-- the server only sees who, to whom and when. Kept 30 days, at most 500 per person.
CREATE TABLE IF NOT EXISTS mailbox (
  id TEXT PRIMARY KEY,
  to_key TEXT NOT NULL,
  from_key TEXT NOT NULL,
  at INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  json TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS mailbox_to ON mailbox (to_key, at);
CREATE INDEX IF NOT EXISTS mailbox_expires ON mailbox (expires);
