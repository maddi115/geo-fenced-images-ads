// snapshot.c - sending replies of any size without ever blocking the server:
//   small (< 8 KB)                 -> one text message
//   bigger                         -> squeezed with deflate, one binary message
//   still bigger than 60 KB        -> squeezed, then sent in "part" pieces (base64url)
// Everything waits in the connection's own queue and goes out as the socket takes it.
#include "snapshot.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

#include "../checks/signing.h"
#include "../server.h"

#define SMALL (8 * 1024)
#define MAX_WAITING (8 * 1024 * 1024)   // a phone that can't keep up is dropped

uint8_t *deflate_raw(const char *in, size_t n, size_t *out_n) {
    z_stream z;
    memset(&z, 0, sizeof z);
    if (deflateInit2(&z, 6, Z_DEFLATED, -15, 8, Z_DEFAULT_STRATEGY) != Z_OK) return NULL;
    size_t cap = deflateBound(&z, (uLong)n);
    uint8_t *out = malloc(cap);
    if (!out) { deflateEnd(&z); return NULL; }
    z.next_in = (Bytef *)in;
    z.avail_in = (uInt)n;
    z.next_out = out;
    z.avail_out = (uInt)cap;
    int r = deflate(&z, Z_FINISH);
    *out_n = z.total_out;
    deflateEnd(&z);
    if (r != Z_STREAM_END) { free(out); return NULL; }
    return out;
}

static void enqueue(Conn *c, int binary, const void *data, size_t n) {
    if (c->ws.dead) return;
    if (c->out_waiting + n > MAX_WAITING) { c->ws.dead = 1; return; }
    OutMsg *m = malloc(sizeof *m + n);
    if (!m) { c->ws.dead = 1; return; }
    m->next = NULL;
    m->binary = binary;
    m->n = n;
    memcpy(m->data, data, n);
    if (c->out_tail) c->out_tail->next = m; else c->out_head = m;
    c->out_tail = m;
    c->out_waiting += n;
}

void conn_pump(Conn *c) {
    while (c->out_head && !c->ws.dead) {
        OutMsg *m = c->out_head;
        if (c->ws.out_len + m->n + 14 > WS_OUTBUF) break;      // no room yet: epoll calls us again
        if ((m->binary ? ws_send_binary(&c->ws, m->data, m->n) : ws_send_text(&c->ws, m->data, m->n)) < 0) break;
        c->out_head = m->next;
        if (!c->out_head) c->out_tail = NULL;
        c->out_waiting -= m->n;
        free(m);
    }
}

void conn_send(Conn *c, const char *json, size_t n) {
    static unsigned part_id;
    if (n <= SMALL) {
        enqueue(c, 0, json, n);
    } else {
        size_t zn;
        uint8_t *z = deflate_raw(json, n, &zn);
        if (!z) { c->ws.dead = 1; return; }
        if (zn <= PROTO_SERVER_PART_BYTES) {
            enqueue(c, 1, z, zn);
        } else {
            size_t piece = PROTO_SERVER_PART_BYTES / 4 * 3, parts = (zn + piece - 1) / piece;
            char *msg = malloc(PROTO_SERVER_PART_BYTES + 200);
            unsigned id = ++part_id;
            for (size_t i = 0; msg && i < parts; i++) {
                size_t len = i + 1 < parts ? piece : zn - i * piece;
                int h = snprintf(msg, 200, "{\"t\":\"part\",\"id\":\"s%u\",\"i\":%zu,\"n\":%zu,\"z\":1,\"d\":\"", id, i, parts);
                size_t d = b64url_encode(z + i * piece, len, msg + h);
                memcpy(msg + h + d, "\"}", 2);
                enqueue(c, 0, msg, (size_t)h + d + 2);
            }
            if (!msg) c->ws.dead = 1;
            free(msg);
        }
        free(z);
    }
    conn_pump(c);
}
