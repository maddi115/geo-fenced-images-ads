// negentropy.c - see negentropy.h
//
// A bucket's fingerprint = the first 16 hex of SHA-256 over its sorted "id:v\n" lines.
// The phone sends its 16; the server sends back the full "id:v" list of only the buckets that
// differ; the phone then asks for ("get") what it is missing and drops what is gone.
// A phone with nothing yet gets the whole set at once (if it isn't huge).
#include "negentropy.h"

#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/sha256.h"
#include "../db/db.h"
#include "../p2p/proof.h"
#include "areas.h"
#include "live.h"

#define SNAPSHOT_MAX (1024 * 1024)   // a first-time phone gets the whole set in one reply up to this
#define GET_BUDGET (512 * 1024)      // one "items" reply holds about this much; the rest comes next

int set_name_ok(const char *set) {
    if (!strcmp(set, "zones")) return 1;
    if (!strncmp(set, "m:", 2)) return field_hex32(set + 2);
    return area_name_ok(set);
}

int bucket_of(const char *id) {
    uint8_t d[32];
    sha256(id, strlen(id), d);
    return d[0] >> 4;
}

typedef struct { Buf lines[PROTO_BUCKETS]; int64_t count; } Lines;
static void add_line(void *ctx, const char *set, const char *id, int64_t v) {
    (void)set;
    Lines *l = ctx;
    buf_printf(&l->lines[bucket_of(id)], "%s:%lld\n", id, (long long)v);
    l->count++;
}

void set_print(const char *set, SetPrint *out) {
    Lines l;
    memset(&l, 0, sizeof l);
    db_each_in_set(set, add_line, &l);
    Buf all;
    buf_init(&all);
    for (int i = 0; i < PROTO_BUCKETS; i++) {
        char h[65];
        if (l.lines[i].len) { sha256_hex(l.lines[i].p, l.lines[i].len, h); h[16] = 0; }
        else h[0] = 0;
        strcpy(out->fp[i], h);
        buf_printf(&all, "%s\n", h);
        buf_free(&l.lines[i]);
    }
    char h[65];
    sha256_hex(all.p, all.len, h);
    h[32] = 0;
    strcpy(out->total, h);
    out->count = l.count;
    buf_free(&all);
}

typedef struct { Buf *b; int first, bucket_want[PROTO_BUCKETS]; int64_t n; } Diff;
static void add_diff(void *ctx, const char *set, const char *id, int64_t v) {
    (void)set;
    Diff *d = ctx;
    int k = bucket_of(id);
    if (!d->bucket_want[k]) return;
    buf_printf(d->b, "%s\"%s:%lld\"", d->first ? "" : ",", id, (long long)v);
    d->first = 0;
}

typedef struct { Buf *b; int first, full; const char *set; } Snap;
static void add_item(void *ctx, const char *set, const char *id, int64_t v) {
    (void)v;
    Snap *s = ctx;
    if (s->full) return;
    if (!s->first) buf_puts(s->b, ",");
    item_envelope(s->b, set, id);
    s->first = 0;
    if (s->b->len > SNAPSHOT_MAX) s->full = 1;
}

static void head(Buf *b, const char *t, const char *set) {
    buf_printf(b, "{\"t\":\"%s\",\"set\":", t);
    buf_js_string(b, set, strlen(set));
}

void on_sync(Conn *c, const Json *m) {
    const char *set = json_str(m, "set");
    const Json *fp = json_get(m, "fp");
    if (!set || strlen(set) > 60 || !set_name_ok(set) || !fp || fp->type != J_ARR || fp->len != PROTO_BUCKETS) return;
    SetPrint mine;
    set_print(set, &mine);
    int differ[PROTO_BUCKETS], any = 0, empty = 1;
    for (int i = 0; i < PROTO_BUCKETS; i++) {
        const Json *f = &fp->items[i];
        const char *theirs = f->type == J_STR ? f->str : "?";
        differ[i] = strcmp(theirs, mine.fp[i]) != 0;
        any |= differ[i];
        if (theirs[0]) empty = 0;
    }
    Buf b;
    buf_init(&b);
    if (!any) {
        head(&b, "same", set);
    } else if (empty) {                                      // first time: the whole set, if not huge
        head(&b, "items", set);
        buf_puts(&b, ",\"full\":true,\"items\":[");
        Snap s = {.b = &b, .first = 1, .set = set};
        db_each_in_set(set, add_item, &s);
        buf_puts(&b, "]");
        if (s.full) { buf_free(&b); buf_init(&b); empty = 0; }   // too big: fall back to the diff below
    }
    if (any && !empty) {
        head(&b, "diff", set);
        buf_puts(&b, ",\"buckets\":{");
        for (int i = 0, first = 1; i < PROTO_BUCKETS; i++) {
            if (!differ[i]) continue;
            buf_printf(&b, "%s\"%d\":[", first ? "" : ",", i);
            first = 0;
            Diff d = {.b = &b, .first = 1};
            d.bucket_want[i] = 1;
            db_each_in_set(set, add_diff, &d);   // (one pass per differing bucket: sets are small)
            buf_puts(&b, "]");
        }
        buf_puts(&b, "}");
    }
    buf_puts(&b, ",\"proof\":");
    proof_json(&b, set, &mine);
    buf_puts(&b, "}");
    if (!b.failed) conn_send(c, b.p, b.len);
    buf_free(&b);
}

void on_get(Conn *c, const Json *m) {
    const char *set = json_str(m, "set");
    const Json *ids = json_get(m, "ids");
    if (!set || strlen(set) > 60 || !set_name_ok(set) || !ids || ids->type != J_ARR || ids->len > PROTO_MAX_GET) return;
    Buf b, more, gone;
    buf_init(&b);
    buf_init(&more);
    buf_init(&gone);
    head(&b, "items", set);
    buf_puts(&b, ",\"items\":[");
    int sent = 0;
    for (size_t i = 0; i < ids->len; i++) {
        const Json *id = &ids->items[i];
        if (id->type != J_STR || id->len > 47) continue;
        if (b.len > GET_BUDGET) {                            // full: the phone asks for these next
            buf_puts(&more, more.len ? "," : "");
            buf_js_string(&more, id->str, id->len);
            continue;
        }
        size_t before = b.len;
        if (sent) buf_puts(&b, ",");
        if (item_envelope(&b, set, id->str)) sent++;
        else {
            b.len = before;
            b.p[b.len] = 0;
            buf_puts(&gone, gone.len ? "," : "");
            buf_js_string(&gone, id->str, id->len);
        }
    }
    buf_puts(&b, "],\"more\":[");
    if (more.len) buf_add(&b, more.p, more.len);
    buf_puts(&b, "],\"gone\":[");
    if (gone.len) buf_add(&b, gone.p, gone.len);
    buf_puts(&b, "]}");
    if (!b.failed) conn_send(c, b.p, b.len);
    buf_free(&b);
    buf_free(&more);
    buf_free(&gone);
}
