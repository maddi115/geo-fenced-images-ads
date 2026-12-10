// members.c - see members.h. Same checks as MemberSchema + memberSignedText(), plus what only a
// server can check: the zone exists, "paid" needs a live paid account, one zone at a time, and
// an old signed join can't be sent again after you left.
#include "members.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/jstext.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "../paid/accounts.h"
#include "../sync/live.h"
#include "../zones/zones.h"

typedef struct { const char *keep; char sets[32][64]; int n; } Others;
static void other_zone(void *ctx, const char *set, const char *id, int64_t v) {
    (void)id; (void)v;
    Others *o = ctx;
    if (strcmp(set, o->keep) && o->n < 32) snprintf(o->sets[o->n++], 64, "%s", set);
}

void on_member(Conn *c, const Json *m) {
    int64_t rid = 0, joined = 0, expires = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const Json *x = json_get(m, "member");
    if (!x || x->type != J_OBJ) return reply_no(c, rid, "bad-format");
    const char *zone = json_str(x, "zoneId"), *key = json_str(x, "key"), *sig = json_str(x, "sig");
    const Json *name = json_get(x, "name"), *avatar = json_get(x, "avatar"), *bio = json_get(x, "bio"), *paid = json_get(x, "paid");
    if (!field_hex32(zone) || !is_key_text(key) || !is_sig_text(sig) || !field_text(name, 1, CFG_NAME_MAX) ||
        !avatar || !(avatar->type == J_NULL || field_data_image(avatar, CFG_AVATAR_MAX)) || !field_text(bio, 0, CFG_BIO_MAX) ||
        !paid || paid->type != J_BOOL || !field_int(json_get(x, "joinedAt"), &joined) || !field_int(json_get(x, "expiresAt"), &expires))
        return reply_no(c, rid, "bad-format");
    if (!js_valid_name(name->str)) return reply_no(c, rid, "bad-name");
    if (expires != CFG_STAYS) return reply_no(c, rid, "bad-expiry");    // profiles stay until you leave
    if (joined > now + CFG_MAX_FUTURE_MS) return reply_no(c, rid, "from-future");
    if (!zone_exists(zone)) return reply_no(c, rid, "no-zone");
    if (paid->b && !paid_account_live(key, now)) return reply_no(c, rid, "not-paid");

    char set[64];
    snprintf(set, sizeof set, "m:%s", zone);
    int64_t last = db_key_time(key), old_joined = -1;
    db_item_meta(set, key, NULL, NULL, &old_joined, NULL);
    // newer than anything this person signed before (a profile edit keeps its join time)
    if (joined < last || (joined == last && old_joined != joined)) return reply_no(c, rid, "old");

    // memberSignedText(): JSON.stringify(['zone-member/v2', zoneId, key, name, avatar, bio, paid, joinedAt, expiresAt])
    Buf t;
    buf_init(&t);
    buf_printf(&t, "[\"zone-member/v2\",\"%s\",\"%s\",", zone, key);
    buf_js_string(&t, name->str, name->len);
    buf_puts(&t, ",");
    buf_json(&t, avatar);
    buf_puts(&t, ",");
    buf_js_string(&t, bio->str, bio->len);
    buf_puts(&t, paid->b ? ",true," : ",false,");
    buf_js_number(&t, (double)joined);
    buf_puts(&t, ",");
    buf_js_number(&t, (double)expires);
    buf_puts(&t, "]");
    int good = !t.failed && sig_check(key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");

    Buf out;
    buf_init(&out);
    buf_printf(&out, "{\"zoneId\":\"%s\",\"key\":\"%s\",\"name\":", zone, key);
    buf_js_string(&out, name->str, name->len);
    buf_puts(&out, ",\"avatar\":");
    buf_json(&out, avatar);
    buf_puts(&out, ",\"bio\":");
    buf_js_string(&out, bio->str, bio->len);
    buf_puts(&out, paid->b ? ",\"paid\":true" : ",\"paid\":false");
    buf_puts(&out, ",\"joinedAt\":");
    buf_js_number(&out, (double)joined);
    buf_puts(&out, ",\"expiresAt\":");
    buf_js_number(&out, (double)expires);
    buf_printf(&out, ",\"sig\":\"%s\"}", sig);
    if (out.failed) { buf_free(&out); return reply_no(c, rid, "busy"); }

    Others *o = calloc(1, sizeof *o);
    if (!o) { buf_free(&out); return reply_no(c, rid, "busy"); }
    o->keep = set;
    db_each_by_author(key, "member", other_zone, o);
    db_begin();
    for (int i = 0; i < o->n; i++) item_remove(o->sets[i], key);      // one zone at a time
    item_save(set, key, "member", key, joined, expires, out.p);
    db_key_time_set(key, joined);
    db_commit();
    free(o);
    buf_free(&out);
    reply_ok(c, rid, "");
}

// leave a zone. Signed: gfmap-leave-1\n<zone id>\n<at>\n<key>
void on_leave(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *zone = json_str(m, "zoneId"), *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!field_hex32(zone) || !json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-leave-1\n%s\n%lld\n%s", zone, (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    char set[64];
    snprintf(set, sizeof set, "m:%s", zone);
    db_begin();
    item_remove(set, key);
    db_key_time_set(key, at);   // joins signed before this can't come back
    db_commit();
    reply_ok(c, rid, "");
}
