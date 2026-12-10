// seed.c - in every room the server asks about 2 phones to be "seeders": they answer
// newcomers' "send me what you have" first, so the server doesn't have to. The two that have
// been in the room longest are picked (they're the most likely to stay).
#include <string.h>

#include "p2p.h"

#define SEEDERS 2

void seed_update(Room *r) {
    // the SEEDERS earliest joiners
    int pick[SEEDERS], npick = 0;
    for (int k = 0; k < SEEDERS; k++) {
        int best = -1;
        for (int i = 0; i < r->n; i++) {
            int taken = 0;
            for (int j = 0; j < npick; j++) if (pick[j] == i) taken = 1;
            if (!taken && (best < 0 || r->m[i].joined < r->m[best].joined)) best = i;
        }
        if (best >= 0) pick[npick++] = best;
    }
    for (int i = 0; i < r->n; i++) {
        int want = 0;
        for (int j = 0; j < npick; j++) if (pick[j] == i) want = 1;
        if (want == r->m[i].seeding) continue;
        r->m[i].seeding = want;
        Buf b;
        buf_init(&b);
        buf_puts(&b, "{\"t\":\"seed\",\"room\":");
        buf_js_string(&b, r->name, strlen(r->name));
        buf_printf(&b, ",\"on\":%s}", want ? "true" : "false");
        conn_send(r->m[i].c, b.p, b.len);
        buf_free(&b);
    }
}
