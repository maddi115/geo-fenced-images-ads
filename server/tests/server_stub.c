// server_stub.c - stands in for app/main.c in the tests: no sockets, replies are kept.
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "../app/checks/signing.h"
#include "../app/config.h"
#include "../app/server.h"

int g_dev = 1;
char t_last_reply[4096];
int64_t t_now;
Conn *t_conns[16];   // tests put their connections here (for live pushes)

int64_t now_ms(void) {
    if (t_now) return t_now;
    struct timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
Conn **conns_all(int *count) { *count = 16; return t_conns; }
int signed_fresh(int64_t at, const char *key, const char *sig, const char *text, size_t n) {
    int64_t d = at - now_ms();
    if (d > CFG_SIGNED_AT_WINDOW_MS || d < -CFG_SIGNED_AT_WINDOW_MS) return 0;
    return sig_check(key, sig, text, n);
}
void reply_ok(Conn *c, int64_t rid, const char *extra) { (void)c; snprintf(t_last_reply, sizeof t_last_reply, "ok%s", extra ? extra : ""); }
void reply_no(Conn *c, int64_t rid, const char *why) { (void)c; snprintf(t_last_reply, sizeof t_last_reply, "no:%s", why); }
