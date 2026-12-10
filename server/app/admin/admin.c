// admin.c - see admin.h. Admin keys come from the ADMIN_KEYS setting (commas) and the file
// data/admin-keys (one per line). `--dev` makes every key admin, for local testing only.
#include "admin.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "../sync/live.h"

#define MAX_ADMINS 32
static char admins[MAX_ADMINS][44];
static int nadmins;

static void add_key(const char *s, size_t n) {
    while (n && (s[0] == ' ' || s[0] == '\t')) { s++; n--; }
    while (n && (s[n - 1] == ' ' || s[n - 1] == '\r' || s[n - 1] == '\n' || s[n - 1] == '\t')) n--;
    if (n != 43 || nadmins >= MAX_ADMINS) return;
    char k[44];
    memcpy(k, s, 43);
    k[43] = 0;
    if (!is_key_text(k)) { fprintf(stderr, "admin: skipped a key that isn't 43 letters of base64url\n"); return; }
    for (int i = 0; i < nadmins; i++) if (!strcmp(admins[i], k)) return;
    strcpy(admins[nadmins++], k);
}

void admin_load(const char *file) {
    const char *env = getenv("ADMIN_KEYS");
    while (env && *env) {
        const char *comma = strchr(env, ',');
        size_t n = comma ? (size_t)(comma - env) : strlen(env);
        add_key(env, n);
        env = comma ? comma + 1 : NULL;
    }
    FILE *f = fopen(file, "r");
    if (f) {
        char line[256];
        while (fgets(line, sizeof line, f)) if (line[0] != '#') add_key(line, strlen(line));
        fclose(f);
    }
}

int is_admin(const char *key) {
    if (g_dev) return is_key_text(key);
    for (int i = 0; i < nadmins; i++) if (!strcmp(admins[i], key)) return 1;
    return 0;
}

void admin_list_json(Buf *b) {
    buf_puts(b, "[");
    for (int i = 0; i < nadmins; i++) buf_printf(b, "%s\"%s\"", i ? "," : "", admins[i]);
    buf_puts(b, "]");
}

typedef struct { int n, cap; struct { char set[64]; char id[48]; } *rows; } Rows;
static void keep_row(void *ctx, const char *set, const char *id, int64_t v) {
    (void)v;
    Rows *r = ctx;
    if (r->n == r->cap) {
        int cap = r->cap ? r->cap * 2 : 64;
        void *p = realloc(r->rows, (size_t)cap * sizeof *r->rows);
        if (!p) return;
        r->rows = p;
        r->cap = cap;
    }
    snprintf(r->rows[r->n].set, 64, "%s", set);
    snprintf(r->rows[r->n].id, 48, "%s", id);
    r->n++;
}

// delete every post (the admin's "Reset all"). Signed: gfmap-wipe-1\n<at>\n<key>
void on_wipe(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-wipe-1\n%lld\n%s", (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    if (!is_admin(key)) return reply_no(c, rid, "not-admin");
    Rows r = {0};
    db_each_in_sets_like("a:", keep_row, &r);
    db_begin();
    for (int i = 0; i < r.n; i++) {
        int64_t expires = 0;
        if (db_item_meta(r.rows[i].set, r.rows[i].id, NULL, NULL, NULL, &expires)) db_deleted_add(r.rows[i].id, expires);
        item_remove(r.rows[i].set, r.rows[i].id);
    }
    db_commit();
    char extra[48];
    snprintf(extra, sizeof extra, ",\"deleted\":%d", r.n);
    free(r.rows);
    reply_ok(c, rid, extra);
}

// delete a profile zone and everyone's joined profile in it.
// Signed: gfmap-zone-delete-1\n<id>\n<at>\n<key>
void on_zone_delete(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *id = json_str(m, "id"), *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!field_hex32(id) || !json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-zone-delete-1\n%s\n%lld\n%s", id, (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    if (!is_admin(key)) return reply_no(c, rid, "not-admin");
    char set[64];
    snprintf(set, sizeof set, "m:%s", id);
    Rows r = {0};
    db_each_in_set(set, keep_row, &r);
    db_begin();
    for (int i = 0; i < r.n; i++) item_remove(set, r.rows[i].id);
    item_remove("zones", id);
    db_deleted_add(id, CFG_STAYS);
    db_commit();
    free(r.rows);
    reply_ok(c, rid, "");
}
