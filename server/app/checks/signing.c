// signing.c - see signing.h. The math is Monocypher's (vendor/), standard Ed25519 with SHA-512.
#include "signing.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/random.h>
#include <unistd.h>

#include "../../vendor/monocypher-ed25519.h"
#include "../../vendor/monocypher.h"

static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

static int b64_val(char c) {
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '-') return 62;
    if (c == '_') return 63;
    return -1;
}

static int is_b64(const char *s, size_t want) {
    if (!s) return 0;
    size_t i = 0;
    for (; s[i]; i++) if (i >= want || b64_val(s[i]) < 0) return 0;
    return i == want;
}
int is_key_text(const char *s) { return is_b64(s, 43); }
int is_sig_text(const char *s) { return is_b64(s, 86); }

size_t b64url_encode(const uint8_t *in, size_t n, char *out) {
    size_t o = 0;
    for (size_t i = 0; i < n; i += 3) {
        uint32_t v = (uint32_t)in[i] << 16 | (i + 1 < n ? (uint32_t)in[i + 1] << 8 : 0) | (i + 2 < n ? in[i + 2] : 0);
        out[o++] = B64[v >> 18 & 63];
        out[o++] = B64[v >> 12 & 63];
        if (i + 1 < n) out[o++] = B64[v >> 6 & 63];
        if (i + 2 < n) out[o++] = B64[v & 63];
    }
    out[o] = 0;
    return o;
}

int b64url_decode(const char *in, uint8_t *out, size_t want) {
    size_t len = strlen(in), o = 0;
    uint32_t acc = 0;
    int bits = 0;
    for (size_t i = 0; i < len; i++) {
        int v = b64_val(in[i]);
        if (v < 0) return 0;
        acc = acc << 6 | (uint32_t)v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            if (o >= want) return 0;
            out[o++] = (uint8_t)(acc >> bits);
        }
    }
    if (bits && (acc & ((1u << bits) - 1))) return 0;   // leftover bits must be zero (one spelling only)
    return o == want;
}

int sig_check(const char *key, const char *sig, const char *text, size_t n) {
    uint8_t pk[32], sg[64];
    if (!is_key_text(key) || !is_sig_text(sig)) return 0;
    if (!b64url_decode(key, pk, 32) || !b64url_decode(sig, sg, 64)) return 0;
    return crypto_ed25519_check(sg, pk, (const uint8_t *)text, n) == 0;
}

// ---------------------------------------------------------------- the server's own key
static uint8_t g_secret[64];
static char g_public[44];
static int g_ready;

int server_key_load(const char *path) {
    uint8_t seed[32];
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd >= 0) {
        ssize_t r = read(fd, seed, sizeof seed);
        close(fd);
        if (r != (ssize_t)sizeof seed) { fprintf(stderr, "server key: %s is damaged (delete it to make a new one)\n", path); return 0; }
    } else {
        if (getrandom(seed, sizeof seed, 0) != (ssize_t)sizeof seed) return 0;
        fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);   // only this user can read it
        if (fd < 0 || write(fd, seed, sizeof seed) != (ssize_t)sizeof seed) { if (fd >= 0) close(fd); return 0; }
        fsync(fd);
        close(fd);
        printf("made a new server key: %s (keep it; paid stamps are signed with it)\n", path);
    }
    uint8_t pub[32];
    crypto_ed25519_key_pair(g_secret, pub, seed);   // (Monocypher wipes the seed)
    b64url_encode(pub, 32, g_public);
    g_ready = 1;
    return 1;
}

const char *server_key_public(void) { return g_ready ? g_public : ""; }

void server_sign(const char *text, size_t n, char sig_out[87]) {
    uint8_t sig[64];
    crypto_ed25519_sign(sig, g_secret, (const uint8_t *)text, n);
    b64url_encode(sig, 64, sig_out);
}

long b64url_decode_any(const char *in, size_t n, uint8_t *out, size_t cap) {
    size_t o = 0;
    uint32_t acc = 0;
    int bits = 0;
    for (size_t i = 0; i < n; i++) {
        int v = b64_val(in[i]);
        if (v < 0) return -1;
        acc = acc << 6 | (uint32_t)v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            if (o >= cap) return -1;
            out[o++] = (uint8_t)(acc >> bits);
        }
    }
    return (long)o;
}
