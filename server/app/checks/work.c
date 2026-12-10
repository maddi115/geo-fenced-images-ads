// work.c - checking someone's puzzle answer takes one hash
#include "work.h"

#include <stdio.h>

#include "sha256.h"

int work_ok(const char *id, int64_t nonce, int bits) {
    if (bits <= 0) return 1;
    if (nonce < 0 || nonce > 9007199254740991LL) return 0;
    char text[160];
    int n = snprintf(text, sizeof text, "gfmap-work-1:%s:%lld", id, (long long)nonce);
    if (n <= 0 || n >= (int)sizeof text) return 0;
    uint8_t d[32];
    sha256(text, (size_t)n, d);
    int zeros = 0;
    for (int i = 0; i < 32; i++) {
        if (d[i] == 0) { zeros += 8; continue; }
        zeros += __builtin_clz((unsigned)d[i]) - 24;
        break;
    }
    return zeros >= bits;
}
