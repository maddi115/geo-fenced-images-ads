// main.c - the geofence server: one thread, one epoll loop, one SQLite file.
//
//   ./geofence            serve on 127.0.0.1:8787 (Caddy passes /ws here)
//   ./geofence --dev      local testing: every key may act as admin
//   ./geofence --port N   another port
//   ./geofence --no-sandbox   skip the Landlock/seccomp lock-down (to debug)
//
// Messages are JSON (app/protocol.def). Each one goes to its feature folder below.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include "../engine/sandbox.h"
#include "admin/admin.h"
#include "checks/signing.h"
#include "config.h"
#include "db/db.h"
#include "members/members.h"
#include "paid/accounts.h"
#include "p2p/p2p.h"
#include "paid/checkout.h"
#include "posts/posts.h"
#include "server.h"
#include "sync/live.h"
#include "sync/negentropy.h"
#include "zones/zones.h"

int g_dev;
static Conn *conns[CFG_MAX_CONNS];
static int nconns;
static int epfd;
static volatile sig_atomic_t stopping;

int64_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

Conn **conns_all(int *count) {
    *count = CFG_MAX_CONNS;
    return conns;
}

int signed_fresh(int64_t at, const char *key, const char *sig, const char *text, size_t n) {
    int64_t d = at - now_ms();
    if (d > CFG_SIGNED_AT_WINDOW_MS || d < -CFG_SIGNED_AT_WINDOW_MS) return 0;
    return sig_check(key, sig, text, n);
}

void reply_ok(Conn *c, int64_t rid, const char *extra) {
    Buf b;
    buf_init(&b);
    buf_printf(&b, "{\"t\":\"ok\",\"rid\":%lld", (long long)rid);
    buf_puts(&b, extra ? extra : "");
    buf_puts(&b, "}");
    if (!b.failed) conn_send(c, b.p, b.len);
    buf_free(&b);
}

void reply_no(Conn *c, int64_t rid, const char *why) {
    char msg[160];
    int n = snprintf(msg, sizeof msg, "{\"t\":\"no\",\"rid\":%lld,\"why\":\"%s\"}", (long long)rid, why);
    conn_send(c, msg, (size_t)n);
}

// ----------------------------------------------------------------------------------- messages
static void on_hello(Conn *c, const Json *m) {
    int64_t v = 0;
    json_int(m, "v", &v);
    if (v != PROTO_VERSION) {   // an old app: tell it to reload
        char msg[96];
        int n = snprintf(msg, sizeof msg, "{\"t\":\"no\",\"rid\":0,\"why\":\"old-app\",\"v\":%d}", PROTO_VERSION);
        conn_send(c, msg, (size_t)n);
        return;
    }
    c->hello = 1;
    Buf b;
    buf_init(&b);
    buf_printf(&b, "{\"t\":\"hi\",\"v\":%d,\"server\":\"%s\",\"now\":%lld,\"dev\":%s,\"admins\":", PROTO_VERSION, server_key_public(),
               (long long)now_ms(), g_dev ? "true" : "false");
    admin_list_json(&b);
    buf_puts(&b, "}");
    conn_send(c, b.p, b.len);
    buf_free(&b);
}

static void handle(Conn *c, const char *text, size_t n, int from_parts);

// a big message in pieces: {id, i, n, d} where d is base64url of the UTF-8 bytes
static void on_part(Conn *c, const Json *m) {
    const char *id = json_str(m, "id"), *d = json_str(m, "d");
    int64_t i = -1, total = 0;
    json_int(m, "i", &i);
    json_int(m, "n", &total);
    if (!id || strlen(id) >= sizeof c->part_id || !d || total < 1 || total > PROTO_MAX_MESSAGE / 1000 || i < 0 || i >= total) {
        c->ws.dead = 1;
        return;
    }
    if (i == 0) {
        buf_free(&c->part);
        snprintf(c->part_id, sizeof c->part_id, "%s", id);
        c->part_next = 0;
        c->part_n = (int)total;
    }
    if (strcmp(id, c->part_id) || i != c->part_next || total != c->part_n) { c->ws.dead = 1; return; }
    size_t dl = strlen(d);
    uint8_t *bytes = malloc(dl);
    long got = bytes ? b64url_decode_any(d, dl, bytes, dl) : -1;
    if (got < 0 || c->part.len + (size_t)got > PROTO_MAX_MESSAGE) { free(bytes); c->ws.dead = 1; return; }
    buf_add(&c->part, (const char *)bytes, (size_t)got);
    free(bytes);
    c->part_next++;
    if (c->part_next == c->part_n) {
        Buf whole = c->part;
        buf_init(&c->part);
        c->part_id[0] = 0;
        if (!whole.failed && whole.len) handle(c, whole.p, whole.len, 1);
        buf_free(&whole);
    }
}

static void handle(Conn *c, const char *text, size_t n, int from_parts) {
    Json *m = json_parse(text, n);
    if (!m || m->type != J_OBJ) { json_free(m); c->ws.dead = 1; return; }   // not our app
    MsgType t = msg_type(json_str(m, "t"));
    if (!c->hello && t != MSG_HELLO && t != MSG_PART) t = MSG_UNKNOWN;
    switch (t) {
    case MSG_HELLO: on_hello(c, m); break;
    case MSG_PART: if (!from_parts) on_part(c, m); break;
    case MSG_WATCH: on_watch(c, m); break;
    case MSG_SYNC: on_sync(c, m); break;
    case MSG_GET: on_get(c, m); break;
    case MSG_POST: on_post(c, m); break;
    case MSG_ZONE: on_zone(c, m); break;
    case MSG_MEMBER: on_member(c, m); break;
    case MSG_DELETE: on_delete(c, m); break;
    case MSG_WIPE: on_wipe(c, m); break;
    case MSG_ZONE_DELETE: on_zone_delete(c, m); break;
    case MSG_LEAVE: on_leave(c, m); break;
    case MSG_PAID_SIGNIN: on_paid_signin(c, m); break;
    case MSG_CHECKOUT: on_checkout(c, m); break;
    case MSG_ROOM_JOIN: on_room_join(c, m); break;
    case MSG_ROOM_LEAVE: on_room_leave(c, m); break;
    case MSG_SIGNAL: on_signal(c, m); break;
    case MSG_RELAY: on_relay(c, m); break;
    case MSG_MAIL_PUT: on_mail_put(c, m); break;
    case MSG_MAIL_GET: on_mail_get(c, m); break;
    case MSG_MAIL_ACK: on_mail_ack(c, m); break;
    case MSG_UNKNOWN: {
        int64_t rid = 0;
        json_int(m, "rid", &rid);
        reply_no(c, rid, c->hello ? "unknown" : "say-hello");
        break;
    }
    }
    json_free(m);
}

static void on_text(WsConn *w, char *msg, size_t n) {
    Conn *c = (Conn *)w;
    // a piece of a big message counts as a tenth (a 1 MB post is about 35 messages' worth)
    double cost = n > 11 && !memcmp(msg, "{\"t\":\"part\"", 11) ? 0.1 : 1;
    if (!bucket_take(&c->rate, now_ms(), CFG_MSGS_PER_SECOND, CFG_MSGS_BURST, cost)) { c->ws.dead = 1; return; }
    handle(c, msg, n, 0);
}

// ----------------------------------------------------------------------------------- connections
static void conn_close(Conn *c) {
    p2p_conn_closed(c);
    epoll_ctl(epfd, EPOLL_CTL_DEL, c->ws.fd, NULL);
    close(c->ws.fd);
    while (c->out_head) { OutMsg *m = c->out_head; c->out_head = m->next; free(m); }
    buf_free(&c->part);
    for (int i = 0; i < CFG_MAX_CONNS; i++) if (conns[i] == c) { conns[i] = NULL; break; }
    nconns--;
    free(c);
}

static void accept_all(int lfd) {
    for (;;) {
        int fd = accept4(lfd, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
        if (fd < 0) return;
        if (nconns >= CFG_MAX_CONNS) { close(fd); continue; }   // full: the app tries again shortly
        Conn *c = calloc(1, sizeof *c);
        if (!c) { close(fd); continue; }
        int one = 1;
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
        c->ws.fd = fd;
        c->ws.open = 1;
        for (int i = 0; i < CFG_MAX_CONNS; i++) if (!conns[i]) { conns[i] = c; break; }
        nconns++;
        struct epoll_event ev = {.events = EPOLLIN, .data.ptr = c};
        epoll_ctl(epfd, EPOLL_CTL_ADD, fd, &ev);
    }
}

static void plain_http(Conn *c) {
    c->ws.in[c->ws.len < WS_INBUF ? c->ws.len : WS_INBUF - 1] = 0;
    const char *req = (const char *)c->ws.in;
    const char *resp = !strncmp(req, "GET /health ", 12)
        ? "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 3\r\nConnection: close\r\n\r\nok\n"
        : "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
    ws_send_raw(&c->ws, resp, strlen(resp));
    c->ws.close_after = 1;
    c->ws.len = 0;
}

static void on_readable(Conn *c) {
    for (;;) {
        if (c->ws.len >= WS_INBUF) { c->ws.dead = 1; return; }
        ssize_t r = recv(c->ws.fd, c->ws.in + c->ws.len, WS_INBUF - c->ws.len, 0);
        if (r == 0) { c->ws.dead = 1; return; }
        if (r < 0) { if (errno == EINTR) continue; if (errno != EAGAIN) c->ws.dead = 1; return; }
        c->ws.len += (size_t)r;
        if (!c->ws.upgraded) {
            if (c->ws.close_after) { c->ws.len = 0; continue; }
            c->ws.in[c->ws.len < WS_INBUF ? c->ws.len : WS_INBUF - 1] = 0;
            if (!strstr((char *)c->ws.in, "\r\n\r\n")) continue;
            if (!ws_is_upgrade(&c->ws)) { plain_http(c); continue; }
            if (ws_handshake(&c->ws) < 0) { c->ws.dead = 1; return; }
        }
        if (ws_read(&c->ws, on_text) < 0) { c->ws.dead = 1; return; }
        if (c->ws.dead) return;
    }
}

// ----------------------------------------------------------------------------------- run-out items
static void expire_one(void *ctx, const char *set, const char *id, int64_t v) {
    (void)ctx; (void)v;
    item_remove(set, id);
}
static void expire_all(void) {
    int64_t now = now_ms();
    db_begin();
    db_each_expired(now, expire_one, NULL);
    paid_accounts_tidy(now);
    p2p_tidy(now);
    db_commit();
}

static void on_stop(int s) { (void)s; stopping = 1; }

int main(int argc, char **argv) {
    int port = CFG_PORT, sandbox = 1;
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--dev")) g_dev = 1;
        else if (!strcmp(argv[i], "--no-sandbox")) sandbox = 0;
        else if (!strcmp(argv[i], "--port") && i + 1 < argc) port = atoi(argv[++i]);
        else { fprintf(stderr, "usage: %s [--dev] [--port N] [--no-sandbox]\n", argv[0]); return 2; }
    }
    setvbuf(stdout, NULL, _IOLBF, 0);
    signal(SIGPIPE, SIG_IGN);
    signal(SIGINT, on_stop);
    signal(SIGTERM, on_stop);
    mkdir(CFG_DATA_DIR, 0700);
    if (!server_key_load(CFG_DATA_DIR "/server-key")) { fprintf(stderr, "can't make or read %s/server-key\n", CFG_DATA_DIR); return 1; }
    admin_load(CFG_DATA_DIR "/admin-keys");
    if (!db_open(CFG_DATA_DIR "/geofence.db")) return 1;
    expire_all();

    int lfd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    int one = 1;
    setsockopt(lfd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    if (bind(lfd, (struct sockaddr *)&addr, sizeof addr) < 0 || listen(lfd, 256) < 0) {
        fprintf(stderr, "can't listen on 127.0.0.1:%d: %s\n", port, strerror(errno));
        return 1;
    }
    epfd = epoll_create1(EPOLL_CLOEXEC);
    ws_set_epoll(epfd);
    struct epoll_event lev = {.events = EPOLLIN, .data.ptr = NULL};
    epoll_ctl(epfd, EPOLL_CTL_ADD, lfd, &lev);
    if (sandbox) fk_sandbox();
    printf("geofence server on 127.0.0.1:%d%s | server key %s | sandbox: %s\n", port, g_dev ? " (DEV: every key is admin)" : "",
           server_key_public(), sandbox ? fk_sandbox_status() : "off");

    int64_t next_expire = now_ms() + CFG_EXPIRE_EVERY_MS;
    struct epoll_event evs[64];
    while (!stopping) {
        int n = epoll_wait(epfd, evs, 64, 1000);
        for (int i = 0; i < n; i++) {
            Conn *c = evs[i].data.ptr;
            if (!c) { accept_all(lfd); continue; }
            if (evs[i].events & (EPOLLERR | EPOLLHUP)) c->ws.dead = 1;
            if (!c->ws.dead && (evs[i].events & EPOLLIN)) on_readable(c);
            if (!c->ws.dead && (evs[i].events & EPOLLOUT) && ws_flush(&c->ws) < 0) c->ws.dead = 1;
            if (!c->ws.dead) conn_pump(c);
            if (c->ws.dead || (c->ws.close_after && !c->ws.out_len)) conn_close(c);
        }
        // live pushes may have filled other connections' queues: let them go out too
        for (int i = 0; i < CFG_MAX_CONNS; i++) {
            Conn *c = conns[i];
            if (c && c->ws.dead) conn_close(c);
        }
        if (now_ms() >= next_expire) { expire_all(); next_expire = now_ms() + CFG_EXPIRE_EVERY_MS; }
    }
    printf("stopping\n");
    db_close();
    return 0;
}
