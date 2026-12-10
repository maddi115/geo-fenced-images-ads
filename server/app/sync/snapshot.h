// snapshot.h - packing big replies: squeezed (deflate) and, if still big, sent in pieces
#pragma once
#include <stddef.h>
#include <stdint.h>

// deflate-raw (the app opens it with DecompressionStream('deflate-raw')). malloc'd, NULL on error.
uint8_t *deflate_raw(const char *in, size_t n, size_t *out_n);
