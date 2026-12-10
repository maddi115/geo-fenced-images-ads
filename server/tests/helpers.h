// helpers.h - a tiny test kit: CHECK(), a fresh database, test keys, and the puzzle solver.
#pragma once
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "../app/checks/sha256.h"
#include "../app/checks/signing.h"
#include "../app/db/db.h"
#include "../app/json/json.h"
#include "../app/server.h"
#include "../vendor/monocypher-ed25519.h"

static int t_pass, t_fail;
#define CHECK(cond, what)                                                         \
    do {                                                                          \
        if (cond) t_pass++;                                                       \
        else { t_fail++; printf("  FAIL %s:%d: %s\n", __FILE__, __LINE__, what); } \
    } while (0)
#define DONE(name) (printf("%s: %d passed, %d failed\n", name, t_pass, t_fail), t_fail ? 1 : 0)

// the stub server (tests/server_stub.c) keeps the last reply here
extern char t_last_reply[4096];
extern int64_t t_now;      // 0 = the real clock

// a fresh database + server key in a new temporary folder (becomes the working folder)
__attribute__((unused)) static void t_fresh_db(void) {
    char dir[] = "/tmp/geofence-test-XXXXXX";
    if (!mkdtemp(dir) || chdir(dir)) { perror("temp folder"); exit(1); }
    if (!server_key_load("server-key") || !db_open("geofence.db")) exit(1);
}

typedef struct { uint8_t secret[64]; char pub[44]; } TKey;
__attribute__((unused)) static void t_key(TKey *k, int n) {
    uint8_t seed[32] = {0}, pub[32];
    seed[0] = (uint8_t)n;
    seed[1] = 0x5a;
    crypto_ed25519_key_pair(k->secret, pub, seed);
    b64url_encode(pub, 32, k->pub);
}
__attribute__((unused)) static void t_sign(const TKey *k, const char *text, size_t n, char out[90]) {
    uint8_t sig[64];
    crypto_ed25519_sign(sig, k->secret, (const uint8_t *)text, n);
    b64url_encode(sig, 64, out);
}
__attribute__((unused)) static long long t_solve(const char *id) {
    for (long long n = 0;; n++) {
        char t[128];
        int len = snprintf(t, sizeof t, "gfmap-work-1:%s:%lld", id, n);
        uint8_t d[32];
        sha256(t, (size_t)len, d);
        int z = 0;
        for (int i = 0; i < 32; i++) { if (!d[i]) { z += 8; continue; } z += __builtin_clz(d[i]) - 24; break; }
        if (z >= 18) return n;
    }
}
// run a handler on a message written as JSON text; returns the reply
__attribute__((unused)) static const char *t_call(void (*fn)(Conn *, const Json *), const char *json) {
    static Conn c;
    memset(&c, 0, sizeof c);
    c.ws.fd = -1;
    c.hello = 1;
    t_last_reply[0] = 0;
    Json *m = json_parse(json, strlen(json));
    if (!m) return "(bad test json)";
    fn(&c, m);
    json_free(m);
    return t_last_reply;
}

// a connection with a real socket pair, so what the server sends can be read back
#include <sys/socket.h>
extern Conn *t_conns[16];
typedef struct { Conn *c; int other; } TConn;
__attribute__((unused)) static TConn t_conn(void) {
    int sv[2];
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, sv)) { perror("socketpair"); exit(1); }
    Conn *c = calloc(1, sizeof *c);
    c->ws.fd = sv[0];
    c->ws.open = c->ws.upgraded = c->hello = 1;
    for (int i = 0; i < 16; i++) if (!t_conns[i]) { t_conns[i] = c; break; }
    TConn t = {c, sv[1]};
    return t;
}
// everything the server sent since last time, as text messages joined by '\n'
__attribute__((unused)) static const char *t_read(TConn *t) {
    static char out[65536];
    static uint8_t raw[65536];
    size_t got = 0;
    for (;;) {
        ssize_t r = recv(t->other, raw + got, sizeof raw - got, MSG_DONTWAIT);
        if (r <= 0) break;
        got += (size_t)r;
    }
    size_t o = 0, i = 0;
    out[0] = 0;
    while (i + 2 <= got) {
        size_t len = raw[i + 1] & 0x7F, h = 2;
        if (len == 126) { len = (size_t)raw[i + 2] << 8 | raw[i + 3]; h = 4; }
        if (i + h + len > got || o + len + 2 > sizeof out) break;
        memcpy(out + o, raw + i + h, len);
        o += len;
        out[o++] = '\n';
        i += h + len;
    }
    out[o] = 0;
    return out;
}
__attribute__((unused)) static void t_drop(TConn *t) {
    for (int i = 0; i < 16; i++) if (t_conns[i] == t->c) t_conns[i] = NULL;
}
// run a handler for one connection
__attribute__((unused)) static void t_on(TConn *t, void (*fn)(Conn *, const Json *), const char *json) {
    Json *m = json_parse(json, strlen(json));
    if (!m) { printf("  (bad test json: %s)\n", json); return; }
    t_last_reply[0] = 0;
    fn(t->c, m);
    json_free(m);
}
