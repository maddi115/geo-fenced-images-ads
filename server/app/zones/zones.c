// zones.c - see zones.h. Same checks as ProfileZoneSchema + zoneSignedText().
#include "zones.h"

#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/jstext.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "../sync/live.h"

int zone_exists(const char *id) { return db_item_meta("zones", id, NULL, NULL, NULL, NULL); }

void on_zone(Conn *c, const Json *m) {
    int64_t rid = 0, created = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const Json *z = json_get(m, "zone");
    if (!z || z->type != J_OBJ) return reply_no(c, rid, "bad-format");
    const char *id = json_str(z, "id"), *admin = json_str(z, "admin"), *sig = json_str(z, "sig");
    const Json *name = json_get(z, "name"), *coords = json_get(z, "coordinates");
    if (!field_hex32(id) || !is_key_text(admin) || !is_sig_text(sig) || !name || name->type != J_STR ||
        !field_int(json_get(z, "createdAt"), &created) || !coords || coords->type != J_ARR || coords->len < 3 || coords->len > 200)
        return reply_no(c, rid, "bad-format");
    size_t nlen = name->len;
    const char *nm = js_trim(name->str, &nlen);          // zod: .trim().min(1).max(32)
    long letters = utf16_len(nm, nlen);
    if (letters < 1 || letters > CFG_ZONE_NAME_MAX) return reply_no(c, rid, "bad-format");
    double lat, lng;
    for (size_t i = 0; i < coords->len; i++)
        if (coords->items[i].type != J_OBJ || !field_latlng(&coords->items[i], &lat, &lng)) return reply_no(c, rid, "bad-format");
    if (!is_admin(admin)) return reply_no(c, rid, "not-admin");
    if (created > now + CFG_MAX_FUTURE_MS) return reply_no(c, rid, "from-future");
    if (db_deleted_has(id, now)) return reply_no(c, rid, "deleted");
    if (zone_exists(id)) return reply_ok(c, rid, "");

    // zoneSignedText(): JSON.stringify(['profile-zone/v1', id, name.trim(), [[lat, lng]...] rounded, createdAt, admin])
    Buf t, out;
    buf_init(&t);
    buf_init(&out);
    buf_printf(&t, "[\"profile-zone/v1\",\"%s\",", id);
    buf_js_string(&t, nm, nlen);
    buf_puts(&t, ",[");
    for (size_t i = 0; i < coords->len; i++) {
        field_latlng(&coords->items[i], &lat, &lng);
        buf_puts(&t, i ? ",[" : "[");
        buf_js_number(&t, js_round6(lat));
        buf_puts(&t, ",");
        buf_js_number(&t, js_round6(lng));
        buf_puts(&t, "]");
    }
    buf_puts(&t, "],");
    buf_js_number(&t, (double)created);
    buf_printf(&t, ",\"%s\"]", admin);
    int good = !t.failed && sig_check(admin, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");

    buf_printf(&out, "{\"id\":\"%s\",\"name\":", id);    // the clean zone, as ProfileZoneSchema keeps it
    buf_js_string(&out, nm, nlen);
    buf_puts(&out, ",\"coordinates\":");
    buf_json(&out, coords);
    buf_puts(&out, ",\"createdAt\":");
    buf_js_number(&out, (double)created);
    buf_printf(&out, ",\"admin\":\"%s\",\"sig\":\"%s\"}", admin, sig);
    if (out.failed) { buf_free(&out); return reply_no(c, rid, "busy"); }
    db_begin();
    item_save("zones", id, "profile-zone", admin, created, CFG_STAYS, out.p);
    db_commit();
    buf_free(&out);
    reply_ok(c, rid, "");
}
