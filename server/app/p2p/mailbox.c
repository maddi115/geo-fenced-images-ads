// mailbox.c - chat messages and pokes for people who aren't reachable directly. They're
// encrypted on the phone (src/identity/box.ts): the server sees who, to whom and when, not
// what. Signed by the sender: gfmap-mail-1\n<id>\n<from>\n<to>\n<at>\n<sha256 of box>
// Kept 30 days, newest 500 per person; 30 a minute per sender.
#include <stdio.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/limits.h"
#include "../checks/sha256.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "p2p.h"

#define MAIL_KEEP_MS (30 * 24 * CFG_HOUR_MS)
#define MAIL_OLDEST_MS (7 * 24 * CFG_HOUR_MS)

typedef struct { Buf *b; int n; } List;
static void add_json(void *ctx, const char *json) {
    List *l = ctx;
    if (l->n++) buf_puts(l->b, ",");
    buf_puts(l->b, json);
}

static void send_mail(Conn *c, const char *items) {
    Buf b;
    buf_init(&b);
    buf_printf(&b, "{\"t\":\"mail\",\"items\":[%s]}", items);
    conn_send(c, b.p, b.len);
    buf_free(&b);
}

void on_mail_put(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const Json *x = json_get(m, "mail");
    const char *id = json_str(x, "id"), *from = json_str(x, "from"), *to = json_str(x, "to"), *sig = json_str(x, "sig");
    const Json *box = json_get(x, "box");
    if (!field_hex32(id) || !is_key_text(from) || !is_key_text(to) || !is_sig_text(sig) || !box || box->type != J_STR ||
        box->len > PROTO_MAIL_MAX || !field_int(json_get(x, "at"), &at))
        return reply_no(c, rid, "bad-format");
    if (at > now + CFG_MAX_FUTURE_MS) return reply_no(c, rid, "from-future");
    if (at < now - MAIL_OLDEST_MS) return reply_no(c, rid, "expired");
    char h[65], lim[64];
    sha256_hex(box->str, box->len, h);
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-mail-1\n%s\n%s\n%s\n%lld\n%s", id, from, to, (long long)at, h);
    int good = sig_check(from, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    snprintf(lim, sizeof lim, "mail:%s", from);
    if (!limit_allows_n(lim, now, 30)) return reply_no(c, rid, "too-fast");

    Buf j;
    buf_init(&j);
    buf_printf(&j, "{\"id\":\"%s\",\"from\":\"%s\",\"to\":\"%s\",\"at\":%lld,\"box\":", id, from, to, (long long)at);
    buf_js_string(&j, box->str, box->len);
    buf_printf(&j, ",\"sig\":\"%s\"}", sig);
    int fresh = !j.failed && db_mail_put(id, to, from, at, at + MAIL_KEEP_MS, j.p);
    if (fresh) {
        limit_key_add(lim, now);
        int n;
        Conn **all = conns_all(&n);                 // they're online: send it now
        for (int i = 0; i < n; i++) if (all[i] && !strcmp(all[i]->mail_key, to)) send_mail(all[i], j.p);
    }
    buf_free(&j);
    reply_ok(c, rid, "");
}

// Signed: gfmap-mail-get-1\n<at>\n<key>. Also: new mail for this key comes live from now on.
void on_mail_get(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-mail-get-1\n%lld\n%s", (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    strcpy(c->mail_key, key);
    Buf items;
    buf_init(&items);
    List l = {&items, 0};
    db_mail_each(key, add_json, &l);
    if (l.n) send_mail(c, items.p);
    buf_free(&items);
    char extra[32];
    snprintf(extra, sizeof extra, ",\"count\":%d", l.n);
    reply_ok(c, rid, extra);
}

// Signed: gfmap-mail-ack-1\n<ids, joined with commas>\n<at>\n<key>
void on_mail_ack(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *key = json_str(m, "key"), *sig = json_str(m, "sig");
    const Json *ids = json_get(m, "ids");
    if (!json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig) || !ids || ids->type != J_ARR || ids->len > 500)
        return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_puts(&t, "gfmap-mail-ack-1\n");
    for (size_t i = 0; i < ids->len; i++) {
        if (ids->items[i].type != J_STR || !field_hex32(ids->items[i].str)) { buf_free(&t); return reply_no(c, rid, "bad-format"); }
        buf_printf(&t, "%s%s", i ? "," : "", ids->items[i].str);
    }
    buf_printf(&t, "\n%lld\n%s", (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    db_begin();
    for (size_t i = 0; i < ids->len; i++) db_mail_del(ids->items[i].str, key);
    db_commit();
    reply_ok(c, rid, "");
}

void p2p_tidy(int64_t now) { db_mail_expire(now); }
