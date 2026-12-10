// proof.c - see proof.h. Signing takes about 20 microseconds, but the same proof is reused for
// a minute while the set doesn't change.
#include "proof.h"

#include <stdio.h>
#include <string.h>

#include "../checks/signing.h"

#define CACHE 64
static struct { char set[64]; char fp[33]; int64_t count, at; char sig[90]; } cache[CACHE];

void proof_json(Buf *b, const char *set, const SetPrint *p) {
    int64_t now = now_ms();
    unsigned h = 2166136261u;
    for (const char *s = set; *s; s++) h = (h ^ (unsigned char)*s) * 16777619u;
    int slot = (int)(h % CACHE);
    if (strcmp(cache[slot].set, set) || strcmp(cache[slot].fp, p->total) || cache[slot].count != p->count ||
        now - cache[slot].at > 60000) {
        snprintf(cache[slot].set, sizeof cache[slot].set, "%s", set);
        strcpy(cache[slot].fp, p->total);
        cache[slot].count = p->count;
        cache[slot].at = now;
        Buf t;
        buf_init(&t);
        buf_printf(&t, "gfmap-proof-1\n%s\n%lld\n%s\n%lld", set, (long long)p->count, p->total, (long long)now);
        server_sign(t.p, t.len, cache[slot].sig);
        buf_free(&t);
    }
    buf_printf(b, "{\"count\":%lld,\"fp\":\"%s\",\"at\":%lld,\"key\":\"%s\",\"sig\":\"%s\"}", (long long)cache[slot].count,
               cache[slot].fp, (long long)cache[slot].at, server_key_public(), cache[slot].sig);
}
