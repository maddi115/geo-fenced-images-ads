// posts.c - see posts.h. Every rule here matches checkPost() in src/posts/post-signing.ts:
// change one, change both.
#include "posts.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/jstext.h"
#include "../checks/sha256.h"
#include "../checks/signing.h"
#include "../checks/work.h"
#include "../config.h"
#include "../db/db.h"
#include "../paid/ads.h"
#include "../sync/areas.h"
#include "../sync/live.h"

#define is_int field_int
#define is_hex32 field_hex32
#define latlng field_latlng
#define data_image field_data_image

// The parts of a post, after the app's own format check (zod: unknown fields are ignored)
typedef struct {
    const Json *at, *coords, *image, *payment, *author, *avatar;
    const char *comment;
    size_t comment_len;
    const char *name, *key, *sig, *id;
    int64_t created, expires, work;
} Parts;

static const char *read_parts(const Json *raw, PostInfo *info, Parts *p) {
    memset(info, 0, sizeof *info);
    memset(p, 0, sizeof *p);
    if (!raw || raw->type != J_OBJ) return "bad-format";
    const char *kind = json_str(raw, "kind");
    if (!kind || (strcmp(kind, "pixel") && strcmp(kind, "icon") && strcmp(kind, "zone"))) return "bad-format";
    strcpy(info->kind, kind);
    int pixel = !strcmp(kind, "pixel"), zone = !strcmp(kind, "zone");
    if (zone) {
        p->coords = json_get(raw, "coordinates");
        if (!p->coords || p->coords->type != J_ARR || p->coords->len < 3 || p->coords->len > 200) return "bad-format";
        info->ncoords = (int)p->coords->len;
        for (size_t i = 0; i < p->coords->len; i++)
            if (p->coords->items[i].type != J_OBJ || !latlng(&p->coords->items[i], &info->coords[i][0], &info->coords[i][1]))
                return "bad-format";
    } else {
        p->at = json_get(raw, "at");
        if (!p->at || p->at->type != J_OBJ || !latlng(p->at, &info->lat, &info->lng)) return "bad-format";
    }
    if (!pixel) {
        p->image = json_get(raw, "imageUrl");
        p->payment = json_get(raw, "paymentId");
        if (!data_image(p->image, -1) || !p->payment || p->payment->type != J_STR || p->payment->len < 1) return "bad-format";
    }
    p->id = json_str(raw, "id");
    const Json *comment = json_get(raw, "comment");
    if (!is_hex32(p->id) || !comment || comment->type != J_STR) return "bad-format";
    p->comment_len = comment->len;
    p->comment = js_trim(comment->str, &p->comment_len);   // the app trims, then checks the length
    long letters = utf16_len(p->comment, p->comment_len);
    if (letters < 0 || letters > (pixel ? CFG_COMMENT_FREE : CFG_COMMENT_PAID)) return "bad-format";
    if (!is_int(json_get(raw, "createdAt"), &p->created) || !is_int(json_get(raw, "expiresAt"), &p->expires) ||
        !is_int(json_get(raw, "work"), &p->work))
        return "bad-format";
    p->author = json_get(raw, "author");
    if (!p->author || p->author->type != J_OBJ) return "bad-format";
    p->key = json_str(p->author, "key");
    const Json *name = json_get(p->author, "name");
    p->avatar = json_get(p->author, "avatar");
    if (!is_key_text(p->key) || !name || name->type != J_STR) return "bad-format";
    long nl = utf16_len(name->str, name->len);
    if (nl < 1 || nl > CFG_NAME_MAX) return "bad-format";
    p->name = name->str;
    if (!p->avatar || !(p->avatar->type == J_NULL || data_image(p->avatar, CFG_AVATAR_MAX))) return "bad-format";
    p->sig = json_str(raw, "sig");
    if (!is_sig_text(p->sig)) return "bad-format";
    strcpy(info->id, p->id);
    strcpy(info->key, p->key);
    info->created = p->created;
    info->expires = p->expires;
    return NULL;
}

static void coord_text(Buf *b, double lat, double lng) {
    char a[48], c[48];
    js_to_fixed6(lat, a);
    js_to_fixed6(lng, c);
    buf_printf(b, "%s,%s", a, c);
}

// signedText() in post-signing.ts
static void signed_text(Buf *b, const PostInfo *info, const Parts *p) {
    char h[65];
    buf_puts(b, "gfmap-post-1\n");
    buf_puts(b, info->kind);
    buf_puts(b, "\n");
    if (!strcmp(info->kind, "zone"))
        for (int i = 0; i < info->ncoords; i++) { if (i) buf_puts(b, ";"); coord_text(b, info->coords[i][0], info->coords[i][1]); }
    else coord_text(b, info->lat, info->lng);
    buf_puts(b, "\n");
    buf_add(b, p->comment, p->comment_len);
    buf_puts(b, "\n");
    if (p->image && p->image->len) { sha256_hex(p->image->str, p->image->len, h); buf_puts(b, h); }
    buf_puts(b, "\n");
    buf_js_number(b, (double)p->created);
    buf_puts(b, "\n");
    buf_js_number(b, (double)p->expires);
    buf_puts(b, "\n");
    buf_puts(b, p->name);
    buf_puts(b, "\n");
    if (p->avatar->type == J_STR && p->avatar->len) { sha256_hex(p->avatar->str, p->avatar->len, h); buf_puts(b, h); }
    buf_puts(b, "\n");
    buf_puts(b, p->key);
}

static int64_t lifetime(const char *kind) {
    return !strcmp(kind, "pixel") ? CFG_LIFE_PIXEL_MS : !strcmp(kind, "icon") ? CFG_LIFE_ICON_MS : CFG_LIFE_ZONE_MS;
}

static void write_latlng(Buf *b, const Json *v) {
    buf_puts(b, "{\"lat\":");
    buf_js_number(b, json_get(v, "lat")->num);
    buf_puts(b, ",\"lng\":");
    buf_js_number(b, json_get(v, "lng")->num);
    buf_puts(b, "}");
}

// the clean post: only the known fields, comment trimmed (what the app's format check keeps)
static char *clean_json(const PostInfo *info, const Parts *p, const char *payment) {
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"kind\":");
    buf_js_string(&b, info->kind, strlen(info->kind));
    if (p->coords) {
        buf_puts(&b, ",\"coordinates\":[");
        for (size_t i = 0; i < p->coords->len; i++) { if (i) buf_puts(&b, ","); write_latlng(&b, &p->coords->items[i]); }
        buf_puts(&b, "]");
    } else {
        buf_puts(&b, ",\"at\":");
        write_latlng(&b, p->at);
    }
    if (p->image) {
        buf_puts(&b, ",\"imageUrl\":");
        buf_js_string(&b, p->image->str, p->image->len);
        buf_puts(&b, ",\"paymentId\":");
        const char *pay = payment ? payment : p->payment->str;
        buf_js_string(&b, pay, strlen(pay));
    }
    buf_printf(&b, ",\"id\":\"%s\",\"comment\":", info->id);
    buf_js_string(&b, p->comment, p->comment_len);
    buf_puts(&b, ",\"createdAt\":");
    buf_js_number(&b, (double)p->created);
    buf_puts(&b, ",\"expiresAt\":");
    buf_js_number(&b, (double)p->expires);
    buf_printf(&b, ",\"author\":{\"key\":\"%s\",\"name\":", p->key);
    buf_js_string(&b, p->name, strlen(p->name));
    buf_puts(&b, ",\"avatar\":");
    buf_json(&b, p->avatar);
    buf_printf(&b, "},\"sig\":\"%s\",\"work\":", p->sig);
    buf_js_number(&b, (double)p->work);
    buf_puts(&b, "}");
    if (b.failed) { buf_free(&b); return NULL; }
    return b.p;
}

const char *post_check(const Json *raw, int64_t now, PostInfo *info, char **json_out) {
    Parts p;
    const char *why = read_parts(raw, info, &p);
    if (why) return why;
    if (!js_valid_name(p.name)) return "bad-name";
    if (p.expires - p.created != lifetime(info->kind)) return "bad-expiry";
    if (p.created > now + CFG_MAX_FUTURE_MS) return "from-future";
    if (p.expires <= now) return "expired";
    Buf t;
    buf_init(&t);
    signed_text(&t, info, &p);
    char id[65];
    sha256_hex(t.p, t.len, id);
    id[32] = 0;
    if (t.failed || strcmp(id, info->id)) { buf_free(&t); return "bad-id"; }
    if (!work_ok(info->id, p.work, CFG_WORK_BITS)) { buf_free(&t); return "no-work"; }
    int good = sig_check(p.key, p.sig, t.p, t.len);
    buf_free(&t);
    if (!good) return "bad-signature";
    if (json_out && !(*json_out = clean_json(info, &p, NULL))) return "too-big";
    return NULL;
}

int post_info_from_json(const char *json, PostInfo *out) {
    Json *j = json_parse(json, strlen(json));
    Parts p;
    int ok = j && !read_parts(j, out, &p);
    json_free(j);
    return ok;
}

// ---------------------------------------------------------------------------------- messages
void on_post(Conn *c, const Json *m) {
    int64_t rid = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const Json *raw = json_get(m, "post");
    PostInfo *info = calloc(1, sizeof *info);
    char *json = NULL;
    if (!info) return reply_no(c, rid, "busy");
    const char *why = post_check(raw, now, info, &json);
    char sets[CFG_ZONE_AREAS_MAX][32];
    int nsets = 0;
    PaidAdRow ad;
    int paid = strcmp(info->kind, "pixel") != 0;
    if (!why && strlen(json) > CFG_POST_MAX_BYTES) why = "too-big";
    if (!why && db_deleted_has(info->id, now)) why = "deleted";
    if (!why) {
        if (paid) nsets = ad_areas(info, sets, CFG_ZONE_AREAS_MAX);
        else { area_of(info->lat, info->lng, sets[0]); nsets = 1; }
        if (nsets < 1) why = "too-big";
    }
    if (!why && db_item_meta(sets[0], info->id, NULL, NULL, NULL, NULL)) {   // already have it
        reply_ok(c, rid, "");
        goto done;
    }
    if (!why && !limit_key_allows(info->key, now)) why = "too-fast";
    if (!why && paid && !ad_paid(info, &ad)) why = "not-paid";
    if (!why && !paid && pixel_taken_over(info, sets[0])) why = "taken-over";
    if (why) { reply_no(c, rid, why); goto done; }

    if (paid) {   // the payment id comes from the server's own record, not the phone
        free(json);
        json = NULL;
        Parts p;
        read_parts(raw, info, &p);
        json = clean_json(info, &p, ad.payment);
        if (!json) { reply_no(c, rid, "busy"); goto done; }
    }
    db_begin();
    for (int i = 0; i < nsets; i++) item_save(sets[i], info->id, info->kind, info->key, info->created, info->expires, json);
    int gone = paid ? ad_take_over(info, sets, nsets) : 0;
    db_commit();
    limit_key_add(info->key, now);
    char extra[64];
    snprintf(extra, sizeof extra, ",\"id\":\"%s\",\"takenOver\":%d", info->id, gone);
    reply_ok(c, rid, extra);
done:
    free(json);
    free(info);
}

typedef struct { int n; char sets[64][64]; } SetList;
static void collect_set(void *ctx, const char *set, const char *id, int64_t v) {
    (void)id; (void)v;
    SetList *l = ctx;
    if (l->n < 64 && set[0] == 'a') snprintf(l->sets[l->n++], 64, "%s", set);
}

// delete a post: its author, or an admin. Signed: gfmap-delete-1\n<id>\n<at>\n<key>
void on_delete(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0;
    json_int(m, "rid", &rid);
    const char *id = json_str(m, "id"), *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!is_hex32(id) || !json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-delete-1\n%s\n%lld\n%s", id, (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    SetList *l = calloc(1, sizeof *l);
    if (!l) return reply_no(c, rid, "busy");
    db_each_set_of(id, collect_set, l);
    char author[48] = "";
    int64_t expires = 0;
    if (!l->n || !db_item_meta(l->sets[0], id, NULL, author, NULL, &expires)) { free(l); return reply_no(c, rid, "not-found"); }
    if (strcmp(author, key) && !is_admin(key)) { free(l); return reply_no(c, rid, "not-yours"); }
    db_begin();
    for (int i = 0; i < l->n; i++) item_remove(l->sets[i], id);
    db_deleted_add(id, expires);
    db_commit();
    free(l);
    reply_ok(c, rid, "");
}
