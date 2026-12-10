// protocol.h - made by tools/gen-protocol.mjs from server/app/protocol.def: do not edit
#pragma once
#include <string.h>

#define PROTO_VERSION 1
#define PROTO_PART_BYTES 3000   // app -> server: bigger messages go in pieces (the engine reads 4 KB at a time)
#define PROTO_SERVER_PART_BYTES 60000   // server -> app: pieces of big messages (fits the 256 KB send queue)
#define PROTO_MAX_MESSAGE 1048576   // biggest whole message, after joining the pieces
#define PROTO_BUCKETS 16   // sync: every set is split in 16 buckets by its ids
#define PROTO_MAX_WATCH 64   // sets one connection can watch at once (map squares + zones + zone profiles)
#define PROTO_MAX_GET 200   // ids per "get"
#define PROTO_AREA_ZOOM 12   // the map squares that posts are grouped by (about 8 km across in LA)
#define PROTO_MAX_ROOMS 4   // rooms one connection can be in (a zone page + the map square)
#define PROTO_SIGNAL_MAX 8192   // one WebRTC setup message (encrypted), bytes
#define PROTO_RELAY_MAX 65536   // one message passed on by the server when phones can't link up
#define PROTO_MAIL_MAX 6000   // one encrypted chat message / poke, letters

// messages from the app
typedef enum {
    MSG_UNKNOWN = 0,
    MSG_HELLO,   // first message: {v}
    MSG_WATCH,   // the sets I want live updates for: {sets: [...]}
    MSG_SYNC,   // my 16 bucket fingerprints for a set: {set, fp: [...16]}
    MSG_GET,   // send me these items: {set, ids: [...]}
    MSG_POST,   // a new post: {rid, post}
    MSG_ZONE,   // a new profile zone (admin-signed): {rid, zone}
    MSG_MEMBER,   // join a zone / update my joined profile: {rid, member}
    MSG_DELETE,   // delete a post (its author or an admin): {rid, id, at, key, sig}
    MSG_WIPE,   // admin: delete every post: {rid, at, key, sig}
    MSG_ZONE_DELETE,   // admin: delete a profile zone: {rid, id, at, key, sig}
    MSG_LEAVE,   // leave a zone: {rid, zoneId, at, key, sig}
    MSG_PAID_SIGNIN,   // TEST paid login: {rid, at, key, sig}
    MSG_CHECKOUT,   // TEST purchase of a paid post: {rid, postId, kind, cents, at, key, sig}
    MSG_PART,   // one piece of a big message: {id, i, n, d}
    MSG_ROOM_JOIN,   // I'm in this room (a zone page / a map square): {room, peer, key, n, at, sig}
    MSG_ROOM_LEAVE,   // left a room: {room}
    MSG_SIGNAL,   // WebRTC setup for one peer, when the public relays don't work: {room, to, data}
    MSG_RELAY,   // last resort: pass this to a peer (or everyone) in the room: {room, to?, data}
    MSG_MAIL_PUT,   // keep this message for someone (they may be offline): {rid, mail}
    MSG_MAIL_GET,   // my messages, and send new ones live: {rid, at, key, sig}
    MSG_MAIL_ACK,   // got them, delete: {rid, ids, at, key, sig}
} MsgType;

static inline MsgType msg_type(const char *t) {
    if (!t) return MSG_UNKNOWN;
    if (!strcmp(t, "hello")) return MSG_HELLO;
    if (!strcmp(t, "watch")) return MSG_WATCH;
    if (!strcmp(t, "sync")) return MSG_SYNC;
    if (!strcmp(t, "get")) return MSG_GET;
    if (!strcmp(t, "post")) return MSG_POST;
    if (!strcmp(t, "zone")) return MSG_ZONE;
    if (!strcmp(t, "member")) return MSG_MEMBER;
    if (!strcmp(t, "delete")) return MSG_DELETE;
    if (!strcmp(t, "wipe")) return MSG_WIPE;
    if (!strcmp(t, "zone_delete")) return MSG_ZONE_DELETE;
    if (!strcmp(t, "leave")) return MSG_LEAVE;
    if (!strcmp(t, "paid_signin")) return MSG_PAID_SIGNIN;
    if (!strcmp(t, "checkout")) return MSG_CHECKOUT;
    if (!strcmp(t, "part")) return MSG_PART;
    if (!strcmp(t, "room_join")) return MSG_ROOM_JOIN;
    if (!strcmp(t, "room_leave")) return MSG_ROOM_LEAVE;
    if (!strcmp(t, "signal")) return MSG_SIGNAL;
    if (!strcmp(t, "relay")) return MSG_RELAY;
    if (!strcmp(t, "mail_put")) return MSG_MAIL_PUT;
    if (!strcmp(t, "mail_get")) return MSG_MAIL_GET;
    if (!strcmp(t, "mail_ack")) return MSG_MAIL_ACK;
    return MSG_UNKNOWN;
}
