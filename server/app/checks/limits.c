// limits.c - see limits.h. Keys are kept in a small table; old ones are forgotten.
#include "limits.h"

#include <string.h>

#include "../config.h"

#define SLOTS 4096
#define MAX_PER_MINUTE 32   // the biggest limit any caller uses
typedef struct { char key[56]; int64_t times[MAX_PER_MINUTE]; int n; } KeySlot;
static KeySlot slots[SLOTS];

static unsigned slot_of(const char *key) {
    unsigned h = 2166136261u;
    for (const char *p = key; *p; p++) h = (h ^ (unsigned char)*p) * 16777619u;
    return h % SLOTS;
}

static KeySlot *find(const char *key, int64_t now) {
    KeySlot *s = &slots[slot_of(key)];
    if (strcmp(s->key, key)) {                        // a different key had this slot: take it over
        int busy = 0;                                 // (only if its minute is over)
        for (int i = 0; i < s->n; i++) if (now - s->times[i] < 60000) busy = 1;
        if (busy && s->key[0]) return NULL;           // both keys share the limit for this minute
        memset(s, 0, sizeof *s);
        strncpy(s->key, key, sizeof s->key - 1);
    }
    return s;
}

int limit_allows_n(const char *key, int64_t now, int max) {
    KeySlot *s = find(key, now);
    if (!s) return 0;
    int recent = 0;
    for (int i = 0; i < s->n; i++) if (now - s->times[i] < 60000) recent++;
    return recent < max && recent < MAX_PER_MINUTE;
}
int limit_key_allows(const char *key, int64_t now) { return limit_allows_n(key, now, CFG_POSTS_PER_MINUTE); }

void limit_key_add(const char *key, int64_t now) {
    KeySlot *s = find(key, now);
    if (!s) return;
    int keep = 0;                                     // drop times older than a minute
    for (int i = 0; i < s->n; i++) if (now - s->times[i] < 60000) s->times[keep++] = s->times[i];
    s->n = keep;
    if (s->n < MAX_PER_MINUTE) s->times[s->n++] = now;
}

int bucket_take(Bucket *b, int64_t now, double per_second, double burst, double cost) {
    if (!b->last_ms) { b->tokens = burst; b->last_ms = now; }
    b->tokens += (double)(now - b->last_ms) / 1000.0 * per_second;
    if (b->tokens > burst) b->tokens = burst;
    b->last_ms = now;
    if (b->tokens < cost) return 0;
    b->tokens -= cost;
    return 1;
}
