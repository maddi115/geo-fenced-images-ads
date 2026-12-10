// limits.h - slow down anyone sending too much: 10 posts a minute per signing key (like the
// app), and a message budget per connection.
#pragma once
#include <stdint.h>

// per signing key: may this key post now? (remembers the last minute for each key)
int limit_key_allows(const char *key, int64_t now_ms);
void limit_key_add(const char *key, int64_t now_ms);
// the same with another limit (up to 32 a minute). Use a prefix for other kinds: "mail:<key>"
int limit_allows_n(const char *key, int64_t now_ms, int max);

// per connection: a bucket of tokens that refills over time. 1 = this message may go on
typedef struct { double tokens; int64_t last_ms; } Bucket;
int bucket_take(Bucket *b, int64_t now_ms, double per_second, double burst, double cost);
