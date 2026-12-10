// negentropy.h - catching up: the phone sends a short fingerprint for each of 16 buckets of a set,
// the server answers with only what differs (like webtorrent-db / Nostr negentropy, simpler).
#pragma once
#include "../server.h"

typedef struct {
    char fp[PROTO_BUCKETS][17];   // "" = empty bucket, else 16 hex
    int64_t count;
    char total[33];               // fingerprint of the whole set
} SetPrint;

int bucket_of(const char *id);                       // 0..15
void set_print(const char *set, SetPrint *out);
void on_sync(Conn *c, const Json *m);
void on_get(Conn *c, const Json *m);
int set_name_ok(const char *set);                     // a:x,y / zones / m:<zone id>
