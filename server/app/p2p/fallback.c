// fallback.c - the last resort: when two phones can't link up directly (a strict work or
// phone network) and the public relays are down, the server passes their messages on.
// Only between people in the same room, and size-limited.
#include <string.h>

#include "p2p.h"

void on_relay(Conn *c, const Json *m) {
    const char *room = json_str(m, "room"), *to = json_str(m, "to");
    const Json *data = json_get(m, "data");
    Room *r = room ? room_find(room) : NULL;
    RoomMember *me = r ? room_member(r, c) : NULL;
    if (!me || !data || data->type != J_STR || data->len > PROTO_RELAY_MAX) return;
    // costs like 4 more messages: this is the expensive path, phones should rarely need it
    if (!bucket_take(&c->rate, now_ms(), 20.0, 80.0, 4)) return;
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"relay\",\"room\":");
    buf_js_string(&b, room, strlen(room));
    buf_printf(&b, ",\"from\":\"%s\",\"data\":", me->peer);
    buf_js_string(&b, data->str, data->len);
    buf_puts(&b, "}");
    for (int i = 0; i < r->n; i++) {
        if (r->m[i].c == c || (to && strcmp(r->m[i].peer, to))) continue;
        conn_send(r->m[i].c, b.p, b.len);
    }
    buf_free(&b);
}
