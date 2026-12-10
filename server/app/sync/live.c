// live.c - see live.h
#include "live.h"

#include <stdlib.h>
#include <string.h>

#include "../db/db.h"
#include "../paid/stamps.h"
#include "negentropy.h"

void on_watch(Conn *c, const Json *m) {
    const Json *sets = json_get(m, "sets");
    if (!sets || sets->type != J_ARR) return;
    c->nwatch = 0;
    for (size_t i = 0; i < sets->len && c->nwatch < PROTO_MAX_WATCH; i++) {
        const Json *s = &sets->items[i];
        if (s->type == J_STR && s->len < 64 && set_name_ok(s->str)) strcpy(c->watch[c->nwatch++], s->str);
    }
}

static int watching(const Conn *c, const char *set) {
    for (int i = 0; i < c->nwatch; i++) if (!strcmp(c->watch[i], set)) return 1;
    return 0;
}

static void push(const char *set, const Buf *msg) {
    int n;
    Conn **all = conns_all(&n);
    for (int i = 0; i < n; i++) if (all[i] && all[i]->hello && watching(all[i], set)) conn_send(all[i], msg->p, msg->len);
}

// "v":..,"item":..(,"stamp":..)
static void fields(Buf *b, const char *kind, const char *id, const char *author, const char *json, int64_t v) {
    buf_printf(b, "\"v\":%lld,\"item\":", (long long)v);
    buf_puts(b, json);
    stamp_for_item(b, kind, id, author, json, now_ms());
}

int64_t item_save(const char *set, const char *id, const char *kind, const char *author, int64_t created, int64_t expires,
                  const char *json) {
    int64_t v = db_item_put(set, id, kind, author, created, expires, json);
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"put\",\"set\":");
    buf_js_string(&b, set, strlen(set));
    buf_puts(&b, ",");
    fields(&b, kind, id, author, json, v);
    buf_puts(&b, "}");
    if (!b.failed) push(set, &b);
    buf_free(&b);
    return v;
}

void item_touch(const char *set, const char *id) {
    char kind[16], author[48];
    int64_t created, expires;
    if (!db_item_meta(set, id, kind, author, &created, &expires)) return;
    char *json = db_item_get(set, id, NULL);
    if (json) item_save(set, id, kind, author, created, expires, json);
    free(json);
}

void item_remove(const char *set, const char *id) {
    if (!db_item_del(set, id)) return;
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"del\",\"set\":");
    buf_js_string(&b, set, strlen(set));
    buf_puts(&b, ",\"id\":");
    buf_js_string(&b, id, strlen(id));
    buf_puts(&b, "}");
    if (!b.failed) push(set, &b);
    buf_free(&b);
}

int item_envelope(Buf *b, const char *set, const char *id) {
    char kind[16], author[48];
    int64_t v;
    if (!db_item_meta(set, id, kind, author, NULL, NULL)) return 0;
    char *json = db_item_get(set, id, &v);
    if (!json) return 0;
    buf_puts(b, "{");
    fields(b, kind, id, author, json, v);
    buf_puts(b, "}");
    free(json);
    return 1;
}
