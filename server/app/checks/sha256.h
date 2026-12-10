// sha256.h - SHA-256, for post ids, picture hashes and the anti-spam puzzle (the app uses the same)
#pragma once
#include <stddef.h>
#include <stdint.h>

void sha256(const void *data, size_t n, uint8_t out[32]);
void sha256_hex(const void *data, size_t n, char out[65]);   // lowercase hex, 0-terminated
