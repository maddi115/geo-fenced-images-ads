// db.h - the database (SQLite, one file). Only this folder talks SQL.
#pragma once
#include <stddef.h>
#include <stdint.h>

int db_open(const char *path);      // 1 = ready
void db_close(void);
void db_begin(void);
void db_commit(void);

// ---- items (posts, zones, members) ----------------------------------------------------------------
// Saves (or replaces) an item and gives it the next version number, which it returns.
int64_t db_item_put(const char *set, const char *id, const char *kind, const char *author,
                    int64_t created, int64_t expires, const char *json);
// The item's json (malloc'd, free it) and version, or NULL if it isn't there.
char *db_item_get(const char *set, const char *id, int64_t *v);
int db_item_meta(const char *set, const char *id, char kind[16], char author[48], int64_t *created, int64_t *expires);
int db_item_del(const char *set, const char *id);           // 1 if something was deleted
int64_t db_count(const char *set);

typedef void (*DbRow)(void *ctx, const char *set, const char *id, int64_t v);
void db_each_in_set(const char *set, DbRow cb, void *ctx);  // sorted by id
void db_each_set_of(const char *id, DbRow cb, void *ctx);   // every set holding this id
void db_each_by_kind(const char *kind, DbRow cb, void *ctx);
void db_each_by_author(const char *author, const char *kind, DbRow cb, void *ctx);
void db_each_expired(int64_t now, DbRow cb, void *ctx);
void db_each_in_sets_like(const char *prefix, DbRow cb, void *ctx);   // e.g. all "a:" sets

// ---- deleted before their time, and replay protection ---------------------------------------------
void db_deleted_add(const char *id, int64_t until);
int db_deleted_has(const char *id, int64_t now);
int64_t db_key_time(const char *key);                       // 0 if never seen
void db_key_time_set(const char *key, int64_t at);

// ---- paid (used only by app/paid/) ------------------------------------------------------------------
typedef struct { int64_t signed_in, until, bought; int test; } PaidAccountRow;
int db_paid_account_get(const char *key, PaidAccountRow *out);
void db_paid_account_put(const char *key, const PaidAccountRow *a);
void db_paid_accounts_drop_expired(int64_t now);

typedef struct { char kind[8]; int64_t cents, at; char buyer[48]; int test; char payment[64]; char sig[90]; } PaidAdRow;
int db_paid_ad_get(const char *post_id, PaidAdRow *out);
void db_paid_ad_put(const char *post_id, const PaidAdRow *a);

// ---- the P2P mailbox (used only by app/p2p/mailbox.c) ---------------------------------------------
int db_mail_put(const char *id, const char *to, const char *from, int64_t at, int64_t expires, const char *json);   // 1 = new
void db_mail_each(const char *to, void (*cb)(void *ctx, const char *json), void *ctx);   // oldest first, up to 500
int db_mail_del(const char *id, const char *to);
void db_mail_expire(int64_t now);
