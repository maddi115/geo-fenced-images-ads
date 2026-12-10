// db.c - see db.h. Prepared statements are made once and kept.
#include "db.h"

#include <sqlite3.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../gen/schema.h"

static sqlite3 *g;

enum {
    S_VERSION, S_PUT, S_GET, S_META, S_DEL, S_COUNT, S_IN_SET, S_SETS_OF, S_BY_KIND, S_BY_AUTHOR, S_EXPIRED, S_LIKE,
    S_DELETED_ADD, S_DELETED_HAS, S_DELETED_CLEAN, S_KT_GET, S_KT_SET,
    S_ACC_GET, S_ACC_PUT, S_ACC_DROP, S_AD_GET, S_AD_PUT,
    S_MAIL_PUT, S_MAIL_LIST, S_MAIL_DEL, S_MAIL_COUNT, S_MAIL_TRIM, S_MAIL_EXPIRE, S_COUNT_ALL
};
static const char *SQL[S_COUNT_ALL] = {
    [S_VERSION] = "UPDATE meta SET val = val + 1 WHERE k = 'version' RETURNING val",
    [S_PUT] = "INSERT OR REPLACE INTO items (set_name, id, kind, author, created, expires, v, json) VALUES (?,?,?,?,?,?,?,?)",
    [S_GET] = "SELECT json, v FROM items WHERE set_name = ? AND id = ?",
    [S_META] = "SELECT kind, author, created, expires FROM items WHERE set_name = ? AND id = ?",
    [S_DEL] = "DELETE FROM items WHERE set_name = ? AND id = ?",
    [S_COUNT] = "SELECT count(*) FROM items WHERE set_name = ?",
    [S_IN_SET] = "SELECT set_name, id, v FROM items WHERE set_name = ? ORDER BY id",
    [S_SETS_OF] = "SELECT set_name, id, v FROM items WHERE id = ?",
    [S_BY_KIND] = "SELECT set_name, id, v FROM items WHERE kind = ?",
    [S_BY_AUTHOR] = "SELECT set_name, id, v FROM items WHERE author = ? AND kind = ?",
    [S_EXPIRED] = "SELECT set_name, id, v FROM items WHERE expires <= ?",
    [S_LIKE] = "SELECT set_name, id, v FROM items WHERE set_name >= ? AND set_name < ?",
    [S_DELETED_ADD] = "INSERT OR REPLACE INTO deleted (id, until) VALUES (?, ?)",
    [S_DELETED_HAS] = "SELECT 1 FROM deleted WHERE id = ? AND until > ?",
    [S_DELETED_CLEAN] = "DELETE FROM deleted WHERE until <= ?",
    [S_KT_GET] = "SELECT last_at FROM key_times WHERE key = ?",
    [S_KT_SET] = "INSERT INTO key_times (key, last_at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET last_at = max(last_at, excluded.last_at)",
    [S_ACC_GET] = "SELECT signed_in, until, bought, test FROM paid_accounts WHERE key = ?",
    [S_ACC_PUT] = "INSERT OR REPLACE INTO paid_accounts (key, signed_in, until, bought, test) VALUES (?,?,?,?,?)",
    [S_ACC_DROP] = "DELETE FROM paid_accounts WHERE until <= ?",
    [S_AD_GET] = "SELECT kind, cents, at, buyer, test, payment, sig FROM paid_ads WHERE post_id = ?",
    [S_AD_PUT] = "INSERT OR REPLACE INTO paid_ads (post_id, kind, cents, at, buyer, test, payment, sig) VALUES (?,?,?,?,?,?,?,?)",
    [S_MAIL_PUT] = "INSERT OR IGNORE INTO mailbox (id, to_key, from_key, at, expires, json) VALUES (?,?,?,?,?,?)",
    [S_MAIL_LIST] = "SELECT json FROM mailbox WHERE to_key = ? ORDER BY at LIMIT 500",
    [S_MAIL_DEL] = "DELETE FROM mailbox WHERE id = ? AND to_key = ?",
    [S_MAIL_COUNT] = "SELECT count(*) FROM mailbox WHERE to_key = ?",
    [S_MAIL_TRIM] = "DELETE FROM mailbox WHERE id IN (SELECT id FROM mailbox WHERE to_key = ? ORDER BY at LIMIT ?)",
    [S_MAIL_EXPIRE] = "DELETE FROM mailbox WHERE expires <= ?",
};
static sqlite3_stmt *st[S_COUNT_ALL];

static void fail(const char *what) {
    fprintf(stderr, "database: %s: %s\n", what, sqlite3_errmsg(g));
    exit(1);   // the database broke: stop rather than lose data (systemd starts us again)
}

static sqlite3_stmt *prep(int i) {
    sqlite3_stmt *s = st[i];
    sqlite3_reset(s);
    sqlite3_clear_bindings(s);
    return s;
}
static void text(sqlite3_stmt *s, int col, const char *v) { sqlite3_bind_text(s, col, v, -1, SQLITE_STATIC); }
static void num(sqlite3_stmt *s, int col, int64_t v) { sqlite3_bind_int64(s, col, v); }
static void run(sqlite3_stmt *s) { if (sqlite3_step(s) != SQLITE_DONE) fail("write"); }

int db_open(const char *path) {
    if (sqlite3_open_v2(path, &g, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, NULL) != SQLITE_OK) {
        fprintf(stderr, "database: can't open %s\n", path);
        return 0;
    }
    char *err = NULL;
    if (sqlite3_exec(g, SCHEMA_SQL, NULL, NULL, &err) != SQLITE_OK) {
        fprintf(stderr, "database: schema: %s\n", err);
        sqlite3_free(err);
        return 0;
    }
    sqlite3_busy_timeout(g, 2000);
    for (int i = 0; i < S_COUNT_ALL; i++)
        if (sqlite3_prepare_v3(g, SQL[i], -1, SQLITE_PREPARE_PERSISTENT, &st[i], NULL) != SQLITE_OK) {
            fprintf(stderr, "database: %s\n  in: %s\n", sqlite3_errmsg(g), SQL[i]);
            return 0;
        }
    return 1;
}

void db_close(void) {
    for (int i = 0; i < S_COUNT_ALL; i++) sqlite3_finalize(st[i]);
    sqlite3_close(g);
    g = NULL;
}

static int depth;   // begin/commit can nest: only the outer pair talks to SQLite
void db_begin(void) { if (depth++ == 0 && sqlite3_exec(g, "BEGIN IMMEDIATE", NULL, NULL, NULL) != SQLITE_OK) fail("begin"); }
void db_commit(void) { if (--depth == 0 && sqlite3_exec(g, "COMMIT", NULL, NULL, NULL) != SQLITE_OK) fail("commit"); }

int64_t db_item_put(const char *set, const char *id, const char *kind, const char *author, int64_t created, int64_t expires,
                    const char *json) {
    sqlite3_stmt *s = prep(S_VERSION);
    if (sqlite3_step(s) != SQLITE_ROW) fail("version");
    int64_t v = sqlite3_column_int64(s, 0);
    sqlite3_reset(s);
    s = prep(S_PUT);
    text(s, 1, set); text(s, 2, id); text(s, 3, kind); text(s, 4, author);
    num(s, 5, created); num(s, 6, expires); num(s, 7, v); text(s, 8, json);
    run(s);
    return v;
}

char *db_item_get(const char *set, const char *id, int64_t *v) {
    sqlite3_stmt *s = prep(S_GET);
    text(s, 1, set); text(s, 2, id);
    if (sqlite3_step(s) != SQLITE_ROW) return NULL;
    const char *j = (const char *)sqlite3_column_text(s, 0);
    char *out = strdup(j ? j : "null");
    if (v) *v = sqlite3_column_int64(s, 1);
    sqlite3_reset(s);
    return out;
}

int db_item_meta(const char *set, const char *id, char kind[16], char author[48], int64_t *created, int64_t *expires) {
    sqlite3_stmt *s = prep(S_META);
    text(s, 1, set); text(s, 2, id);
    if (sqlite3_step(s) != SQLITE_ROW) return 0;
    if (kind) snprintf(kind, 16, "%s", (const char *)sqlite3_column_text(s, 0));
    if (author) snprintf(author, 48, "%s", (const char *)sqlite3_column_text(s, 1));
    if (created) *created = sqlite3_column_int64(s, 2);
    if (expires) *expires = sqlite3_column_int64(s, 3);
    sqlite3_reset(s);
    return 1;
}

int db_item_del(const char *set, const char *id) {
    sqlite3_stmt *s = prep(S_DEL);
    text(s, 1, set); text(s, 2, id);
    run(s);
    return sqlite3_changes(g) > 0;
}

int64_t db_count(const char *set) {
    sqlite3_stmt *s = prep(S_COUNT);
    text(s, 1, set);
    int64_t n = sqlite3_step(s) == SQLITE_ROW ? sqlite3_column_int64(s, 0) : 0;
    sqlite3_reset(s);
    return n;
}

// Rows are copied out first, so a callback may change the database while we go.
typedef struct { char set[64]; char id[48]; int64_t v; } Row;
static void each(sqlite3_stmt *s, DbRow cb, void *ctx) {
    size_t n = 0, cap = 64;
    Row *rows = malloc(cap * sizeof *rows);
    while (rows && sqlite3_step(s) == SQLITE_ROW) {
        if (n == cap) { Row *r = realloc(rows, (cap *= 2) * sizeof *rows); if (!r) break; rows = r; }
        snprintf(rows[n].set, sizeof rows[n].set, "%s", (const char *)sqlite3_column_text(s, 0));
        snprintf(rows[n].id, sizeof rows[n].id, "%s", (const char *)sqlite3_column_text(s, 1));
        rows[n].v = sqlite3_column_int64(s, 2);
        n++;
    }
    sqlite3_reset(s);
    for (size_t i = 0; i < n; i++) cb(ctx, rows[i].set, rows[i].id, rows[i].v);
    free(rows);
}
void db_each_in_set(const char *set, DbRow cb, void *ctx) { sqlite3_stmt *s = prep(S_IN_SET); text(s, 1, set); each(s, cb, ctx); }
void db_each_set_of(const char *id, DbRow cb, void *ctx) { sqlite3_stmt *s = prep(S_SETS_OF); text(s, 1, id); each(s, cb, ctx); }
void db_each_by_kind(const char *kind, DbRow cb, void *ctx) { sqlite3_stmt *s = prep(S_BY_KIND); text(s, 1, kind); each(s, cb, ctx); }
void db_each_by_author(const char *author, const char *kind, DbRow cb, void *ctx) {
    sqlite3_stmt *s = prep(S_BY_AUTHOR); text(s, 1, author); text(s, 2, kind); each(s, cb, ctx);
}
void db_each_expired(int64_t now, DbRow cb, void *ctx) { sqlite3_stmt *s = prep(S_EXPIRED); num(s, 1, now); each(s, cb, ctx); }
void db_each_in_sets_like(const char *prefix, DbRow cb, void *ctx) {
    char hi[64];
    snprintf(hi, sizeof hi, "%s", prefix);
    size_t n = strlen(hi);
    if (!n) return;
    hi[n - 1]++;                                  // "a:" .. "a;" covers every set starting with "a:"
    sqlite3_stmt *s = prep(S_LIKE);
    text(s, 1, prefix); text(s, 2, hi);
    each(s, cb, ctx);
}

void db_deleted_add(const char *id, int64_t until) {
    sqlite3_stmt *s = prep(S_DELETED_ADD); text(s, 1, id); num(s, 2, until); run(s);
}
int db_deleted_has(const char *id, int64_t now) {
    sqlite3_stmt *s = prep(S_DELETED_CLEAN); num(s, 1, now); run(s);
    s = prep(S_DELETED_HAS); text(s, 1, id); num(s, 2, now);
    int has = sqlite3_step(s) == SQLITE_ROW;
    sqlite3_reset(s);
    return has;
}
int64_t db_key_time(const char *key) {
    sqlite3_stmt *s = prep(S_KT_GET); text(s, 1, key);
    int64_t t = sqlite3_step(s) == SQLITE_ROW ? sqlite3_column_int64(s, 0) : 0;
    sqlite3_reset(s);
    return t;
}
void db_key_time_set(const char *key, int64_t at) { sqlite3_stmt *s = prep(S_KT_SET); text(s, 1, key); num(s, 2, at); run(s); }

int db_paid_account_get(const char *key, PaidAccountRow *out) {
    sqlite3_stmt *s = prep(S_ACC_GET); text(s, 1, key);
    if (sqlite3_step(s) != SQLITE_ROW) return 0;
    out->signed_in = sqlite3_column_int64(s, 0);
    out->until = sqlite3_column_int64(s, 1);
    out->bought = sqlite3_column_type(s, 2) == SQLITE_NULL ? 0 : sqlite3_column_int64(s, 2);
    out->test = sqlite3_column_int(s, 3);
    sqlite3_reset(s);
    return 1;
}
void db_paid_account_put(const char *key, const PaidAccountRow *a) {
    sqlite3_stmt *s = prep(S_ACC_PUT);
    text(s, 1, key); num(s, 2, a->signed_in); num(s, 3, a->until);
    if (a->bought) num(s, 4, a->bought); else sqlite3_bind_null(s, 4);
    num(s, 5, a->test);
    run(s);
}
void db_paid_accounts_drop_expired(int64_t now) { sqlite3_stmt *s = prep(S_ACC_DROP); num(s, 1, now); run(s); }

int db_paid_ad_get(const char *post_id, PaidAdRow *o) {
    sqlite3_stmt *s = prep(S_AD_GET); text(s, 1, post_id);
    if (sqlite3_step(s) != SQLITE_ROW) return 0;
    snprintf(o->kind, sizeof o->kind, "%s", (const char *)sqlite3_column_text(s, 0));
    o->cents = sqlite3_column_int64(s, 1);
    o->at = sqlite3_column_int64(s, 2);
    snprintf(o->buyer, sizeof o->buyer, "%s", (const char *)sqlite3_column_text(s, 3));
    o->test = sqlite3_column_int(s, 4);
    snprintf(o->payment, sizeof o->payment, "%s", (const char *)sqlite3_column_text(s, 5));
    snprintf(o->sig, sizeof o->sig, "%s", (const char *)sqlite3_column_text(s, 6));
    sqlite3_reset(s);
    return 1;
}
void db_paid_ad_put(const char *post_id, const PaidAdRow *a) {
    sqlite3_stmt *s = prep(S_AD_PUT);
    text(s, 1, post_id); text(s, 2, a->kind); num(s, 3, a->cents); num(s, 4, a->at);
    text(s, 5, a->buyer); num(s, 6, a->test); text(s, 7, a->payment); text(s, 8, a->sig);
    run(s);
}

// ---------------------------------------------------------------- the P2P mailbox
int db_mail_put(const char *id, const char *to, const char *from, int64_t at, int64_t expires, const char *json) {
    sqlite3_stmt *s = prep(S_MAIL_COUNT); text(s, 1, to);
    int64_t n = sqlite3_step(s) == SQLITE_ROW ? sqlite3_column_int64(s, 0) : 0;
    sqlite3_reset(s);
    if (n >= 500) { s = prep(S_MAIL_TRIM); text(s, 1, to); num(s, 2, n - 499); run(s); }   // keep the newest 500
    s = prep(S_MAIL_PUT);
    text(s, 1, id); text(s, 2, to); text(s, 3, from); num(s, 4, at); num(s, 5, expires); text(s, 6, json);
    run(s);
    return sqlite3_changes(g) > 0;
}
void db_mail_each(const char *to, void (*cb)(void *ctx, const char *json), void *ctx) {
    sqlite3_stmt *s = prep(S_MAIL_LIST); text(s, 1, to);
    while (sqlite3_step(s) == SQLITE_ROW) cb(ctx, (const char *)sqlite3_column_text(s, 0));
    sqlite3_reset(s);
}
int db_mail_del(const char *id, const char *to) {
    sqlite3_stmt *s = prep(S_MAIL_DEL); text(s, 1, id); text(s, 2, to); run(s);
    return sqlite3_changes(g) > 0;
}
void db_mail_expire(int64_t now) { sqlite3_stmt *s = prep(S_MAIL_EXPIRE); num(s, 1, now); run(s); }
