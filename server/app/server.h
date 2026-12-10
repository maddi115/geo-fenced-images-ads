// server.h - what the feature folders share: a connection, replies, and the clock.
#pragma once
#include <stddef.h>
#include <stdint.h>

#include "../engine/ws.h"
#include "checks/limits.h"
#include "gen/protocol.h"
#include "json/json.h"

typedef struct OutMsg OutMsg;
struct OutMsg { OutMsg *next; int binary; size_t n; char data[]; };

typedef struct Conn {
    WsConn ws;                       // first, so the engine's pointer is the connection
    int hello;                       // said hello with the right version
    Bucket rate;                     // messages per second
    int nwatch;
    char watch[PROTO_MAX_WATCH][64]; // sets this connection gets live updates for
    // a big message arriving in pieces
    char part_id[24];
    int part_next, part_n;
    Buf part;
    // waiting to go out (the engine's send queue is full)
    OutMsg *out_head, *out_tail;
    size_t out_waiting;
    // P2P helpers (app/p2p/)
    char mail_key[44];               // proved "I am this key" with mail_get: new mail comes live
    int nrooms;
} Conn;

extern int g_dev;                    // --dev: local testing (any key may act as admin)

int64_t now_ms(void);

// replies. `extra` is more JSON fields (",\"a\":1") or "".
void reply_ok(Conn *c, int64_t rid, const char *extra);
void reply_no(Conn *c, int64_t rid, const char *why);
void conn_send(Conn *c, const char *json, size_t n);   // any size: big ones are packed (sync/snapshot.c)
void conn_pump(Conn *c);                               // send what's waiting, as room frees up

// every open connection (for live updates)
Conn **conns_all(int *count);

// a signed request: `at` must be fresh, and `sig` must be `key`'s signature over `text`
int signed_fresh(int64_t at, const char *key, const char *sig, const char *text, size_t n);
int is_admin(const char *key);
