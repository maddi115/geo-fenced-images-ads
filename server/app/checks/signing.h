// signing.h - Ed25519 signatures (the browser's standard kind) and the base64url text form
// the app uses: keys are 43 characters, signatures 86.
#pragma once
#include <stddef.h>
#include <stdint.h>

int is_key_text(const char *s);        // 43 base64url characters
int is_sig_text(const char *s);        // 86 base64url characters

// 1 if `sig` (86 chars) is `key`'s (43 chars) signature over text[0..n)
int sig_check(const char *key, const char *sig, const char *text, size_t n);

// The server's own key (paid stamps, zone proofs): made once, kept in data/server-key
int server_key_load(const char *path);          // 1 = ready
const char *server_key_public(void);            // 43 chars
void server_sign(const char *text, size_t n, char sig_out[87]);

// base64url without padding
size_t b64url_encode(const uint8_t *in, size_t n, char *out);       // out needs 4n/3+3
int b64url_decode(const char *in, uint8_t *out, size_t want);       // 1 if exactly `want` bytes
long b64url_decode_any(const char *in, size_t n, uint8_t *out, size_t cap);   // bytes written, -1 if bad
