// intro.c - rooms and introductions. A room is a zone page ("zone:<id>") or a map square
// ("area:a:x,y"). Phones say "I'm here" (signed), the server tells the others and passes
// WebRTC setup messages when the public Nostr relays can't. Kept in memory only.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../checks/fields.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../sync/areas.h"
#include "p2p.h"

#define MAX_ROOMS_ALL 4096
static Room *rooms[MAX_ROOMS_ALL];
static int nrooms;

int room_name_ok(const char *name) {
    if (!name || strlen(name) >= ROOM_NAME) return 0;
    if (!strncmp(name, "zone:", 5)) return field_hex32(name + 5);
    if (!strncmp(name, "area:", 5)) return area_name_ok(name + 5);
    return 0;
}

Room *room_find(const char *name) {
    for (int i = 0; i < nrooms; i++) if (!strcmp(rooms[i]->name, name)) return rooms[i];
    return NULL;
}
RoomMember *room_member(Room *r, const Conn *c) {
    for (int i = 0; i < r->n; i++) if (r->m[i].c == c) return &r->m[i];
    return NULL;
}
RoomMember *room_peer(Room *r, const char *peer) {
    for (int i = 0; i < r->n; i++) if (!strcmp(r->m[i].peer, peer)) return &r->m[i];
    return NULL;
}

static void member_json(Buf *b, const RoomMember *x) {
    buf_printf(b, "{\"peer\":\"%s\",\"key\":\"%s\",\"n\":\"%s\",\"at\":%lld,\"sig\":\"%s\",\"seed\":%s}", x->peer, x->key, x->n,
               (long long)x->at, x->sig, x->seeding ? "true" : "false");
}

// tell everyone in the room (except `skip`) about these members / these that left
static void tell_room(Room *r, const RoomMember *joined, const char *gone, const Conn *skip) {
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"room\",\"room\":");
    buf_js_string(&b, r->name, strlen(r->name));
    buf_puts(&b, ",\"peers\":[");
    if (joined) member_json(&b, joined);
    buf_puts(&b, "],\"gone\":[");
    if (gone) buf_printf(&b, "\"%s\"", gone);
    buf_puts(&b, "]}");
    for (int i = 0; i < r->n; i++) if (r->m[i].c != skip) conn_send(r->m[i].c, b.p, b.len);
    buf_free(&b);
}

static void drop_room(Room *r) {
    for (int i = 0; i < nrooms; i++)
        if (rooms[i] == r) {
            rooms[i] = rooms[--nrooms];
            free(r->m);
            free(r);
            return;
        }
}

static void leave(Room *r, Conn *c) {
    for (int i = 0; i < r->n; i++) {
        if (r->m[i].c != c) continue;
        char peer[25];
        strcpy(peer, r->m[i].peer);
        r->m[i] = r->m[--r->n];
        c->nrooms--;
        if (!r->n) { drop_room(r); return; }
        tell_room(r, NULL, peer, NULL);
        seed_update(r);
        return;
    }
}

// Signed by the phone: gfmap-peer-1\n<room>\n<peer>\n<nostr key>\n<at>\n<key>
void on_room_join(Conn *c, const Json *m) {
    const char *room = json_str(m, "room"), *peer = json_str(m, "peer"), *key = json_str(m, "key"), *n = json_str(m, "n"),
               *sig = json_str(m, "sig");
    int64_t at = 0;
    if (!room_name_ok(room) || !peer || strlen(peer) < 8 || strlen(peer) > 24 || !is_key_text(key) || !is_sig_text(sig) ||
        !json_int(m, "at", &at) || (n && strlen(n) > 64))
        return;
    for (const char *p = peer; *p; p++) if (!strchr("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", *p)) return;
    if (!n) n = "";
    for (const char *p = n; *p; p++) if (!strchr("0123456789abcdef", *p)) return;
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-peer-1\n%s\n%s\n%s\n%lld\n%s", room, peer, n, (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return;

    Room *r = room_find(room);
    RoomMember *me = r ? room_member(r, c) : NULL;
    int64_t now = now_ms();
    if (me) {                                      // "still here": refresh, tell others now and then
        if (strcmp(me->peer, peer)) return;        // one id per room per connection
        me->at = at;
        strcpy(me->sig, sig);
        snprintf(me->n, sizeof me->n, "%s", n);
        if (now - me->last_sent > 20000) { me->last_sent = now; tell_room(r, me, NULL, c); }
        return;
    }
    if (c->nrooms >= PROTO_MAX_ROOMS) return;
    if (!r) {
        if (nrooms >= MAX_ROOMS_ALL || !(r = calloc(1, sizeof *r))) return;
        snprintf(r->name, sizeof r->name, "%s", room);
        rooms[nrooms++] = r;
    }
    if (room_peer(r, peer)) return;                // someone else has that id
    if (r->n == r->cap) {
        int cap = r->cap ? r->cap * 2 : 8;
        RoomMember *nm = realloc(r->m, (size_t)cap * sizeof *nm);
        if (!nm) return;
        r->m = nm;
        r->cap = cap;
    }
    me = &r->m[r->n++];
    memset(me, 0, sizeof *me);
    me->c = c;
    strcpy(me->peer, peer);
    strcpy(me->key, key);
    snprintf(me->n, sizeof me->n, "%s", n);
    strcpy(me->sig, sig);
    me->at = at;
    me->joined = now;
    me->last_sent = now;
    c->nrooms++;

    Buf b;                                         // the newcomer gets everyone
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"room\",\"room\":");
    buf_js_string(&b, room, strlen(room));
    buf_puts(&b, ",\"peers\":[");
    for (int i = 0, first = 1; i < r->n; i++) {
        if (r->m[i].c == c) continue;
        if (!first) buf_puts(&b, ",");
        member_json(&b, &r->m[i]);
        first = 0;
    }
    buf_puts(&b, "],\"gone\":[]}");
    conn_send(c, b.p, b.len);
    buf_free(&b);
    tell_room(r, me, NULL, c);                     // and everyone gets the newcomer
    seed_update(r);
}

void on_room_leave(Conn *c, const Json *m) {
    Room *r = room_find(json_str(m, "room") ? json_str(m, "room") : "");
    if (r) leave(r, c);
}

void p2p_conn_closed(Conn *c) {
    for (int i = nrooms - 1; i >= 0 && c->nrooms > 0; i--) {
        if (i >= nrooms) continue;
        Room *r = rooms[i];
        if (room_member(r, c)) leave(r, c);
    }
}

// pass one WebRTC setup message (already encrypted by the phone) to one peer in the room
void on_signal(Conn *c, const Json *m) {
    const char *room = json_str(m, "room"), *to = json_str(m, "to");
    const Json *data = json_get(m, "data");
    Room *r = room ? room_find(room) : NULL;
    RoomMember *me = r ? room_member(r, c) : NULL, *them = r && to ? room_peer(r, to) : NULL;
    if (!me || !them || !data || data->type != J_STR || data->len > PROTO_SIGNAL_MAX) return;
    Buf b;
    buf_init(&b);
    buf_puts(&b, "{\"t\":\"signal\",\"room\":");
    buf_js_string(&b, room, strlen(room));
    buf_printf(&b, ",\"from\":\"%s\",\"data\":", me->peer);
    buf_js_string(&b, data->str, data->len);
    buf_puts(&b, "}");
    conn_send(them->c, b.p, b.len);
    buf_free(&b);
}
