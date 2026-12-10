// json.c - see json.h. Small on purpose: messages are a few KB, at most a few hundred.
#include "json.h"

#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_DEPTH 16
#define MAX_NODES 20000

typedef struct {
    const char *s, *end;
    char *arena;
    size_t used, cap;
    int nodes;
} P;

static void *grab(P *p, size_t n) {          // everything lives in one block
    n = (n + 15) & ~(size_t)15;
    if (p->used + n > p->cap) return NULL;
    void *r = p->arena + p->used;
    p->used += n;
    return r;
}

static void ws(P *p) { while (p->s < p->end && (*p->s == ' ' || *p->s == '\n' || *p->s == '\r' || *p->s == '\t')) p->s++; }

static int hex4(const char *s, unsigned *out) {
    unsigned v = 0;
    for (int i = 0; i < 4; i++) {
        char c = s[i];
        v <<= 4;
        if (c >= '0' && c <= '9') v |= (unsigned)(c - '0');
        else if (c >= 'a' && c <= 'f') v |= (unsigned)(c - 'a' + 10);
        else if (c >= 'A' && c <= 'F') v |= (unsigned)(c - 'A' + 10);
        else return 0;
    }
    *out = v;
    return 1;
}

static size_t put_utf8(char *o, unsigned cp) {
    if (cp < 0x80) { o[0] = (char)cp; return 1; }
    if (cp < 0x800) { o[0] = (char)(0xC0 | cp >> 6); o[1] = (char)(0x80 | (cp & 63)); return 2; }
    if (cp < 0x10000) { o[0] = (char)(0xE0 | cp >> 12); o[1] = (char)(0x80 | (cp >> 6 & 63)); o[2] = (char)(0x80 | (cp & 63)); return 3; }
    o[0] = (char)(0xF0 | cp >> 18); o[1] = (char)(0x80 | (cp >> 12 & 63)); o[2] = (char)(0x80 | (cp >> 6 & 63)); o[3] = (char)(0x80 | (cp & 63));
    return 4;
}

static char *parse_string(P *p, size_t *len) {   // p->s is just past the opening quote
    const char *q = p->s;
    size_t raw = 0;
    while (q < p->end && *q != '"') { if (*q == '\\') q++; q++; raw++; }
    if (q >= p->end) return NULL;
    char *out = grab(p, raw * 4 + 1), *o = out;   // escapes never grow the text
    if (!out) return NULL;
    while (p->s < p->end && *p->s != '"') {
        unsigned char c = (unsigned char)*p->s++;
        if (c < 0x20) return NULL;                 // raw control characters aren't allowed
        if (c != '\\') { *o++ = (char)c; continue; }
        if (p->s >= p->end) return NULL;
        char e = *p->s++;
        switch (e) {
        case '"': *o++ = '"'; break;
        case '\\': *o++ = '\\'; break;
        case '/': *o++ = '/'; break;
        case 'b': *o++ = '\b'; break;
        case 'f': *o++ = '\f'; break;
        case 'n': *o++ = '\n'; break;
        case 'r': *o++ = '\r'; break;
        case 't': *o++ = '\t'; break;
        case 'u': {
            unsigned cp, lo;
            if (p->end - p->s < 4 || !hex4(p->s, &cp)) return NULL;
            p->s += 4;
            if (cp >= 0xD800 && cp <= 0xDBFF) {      // a pair makes one character
                if (p->end - p->s < 6 || p->s[0] != '\\' || p->s[1] != 'u' || !hex4(p->s + 2, &lo) || lo < 0xDC00 || lo > 0xDFFF)
                    return NULL;                     // a lone half can't be signed the same way: refuse
                p->s += 6;
                cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            } else if (cp >= 0xDC00 && cp <= 0xDFFF) return NULL;
            o += put_utf8(o, cp);
            break;
        }
        default: return NULL;
        }
    }
    if (p->s >= p->end) return NULL;
    p->s++;                                         // closing quote
    *o = 0;
    *len = (size_t)(o - out);
    if (utf16_len(out, *len) < 0) return NULL;      // not valid UTF-8
    return out;
}

static int parse_value(P *p, Json *v, int depth);

static int parse_list(P *p, Json *v, int depth, int obj) {
    // two passes would be faster to write; one pass with a small growing array is fine here
    size_t cap = 8, n = 0;
    Json *items = malloc(cap * sizeof *items);
    char **keys = obj ? malloc(cap * sizeof *keys) : NULL;
    if (!items || (obj && !keys)) { free(items); free(keys); return 0; }
    ws(p);
    if (p->s < p->end && *p->s == (obj ? '}' : ']')) { p->s++; goto done; }
    for (;;) {
        if (n == cap) {
            cap *= 2;
            Json *ni = realloc(items, cap * sizeof *items);
            if (!ni) goto fail;
            items = ni;
            if (obj) { char **nk = realloc(keys, cap * sizeof *keys); if (!nk) goto fail; keys = nk; }
        }
        ws(p);
        if (obj) {
            size_t kl;
            if (p->s >= p->end || *p->s != '"') goto fail;
            p->s++;
            if (!(keys[n] = parse_string(p, &kl))) goto fail;
            ws(p);
            if (p->s >= p->end || *p->s != ':') goto fail;
            p->s++;
        }
        if (!parse_value(p, &items[n], depth + 1)) goto fail;
        n++;
        ws(p);
        if (p->s >= p->end) goto fail;
        if (*p->s == ',') { p->s++; continue; }
        if (*p->s == (obj ? '}' : ']')) { p->s++; break; }
        goto fail;
    }
done:
    v->type = obj ? J_OBJ : J_ARR;
    v->len = n;
    v->items = grab(p, n * sizeof *items + 1);
    v->keys = obj ? grab(p, n * sizeof *keys + 1) : NULL;
    if (!v->items || (obj && !v->keys)) goto fail;
    memcpy(v->items, items, n * sizeof *items);
    if (obj) memcpy(v->keys, keys, n * sizeof *keys);
    free(items);
    free(keys);
    return 1;
fail:
    free(items);
    free(keys);
    return 0;
}

static int parse_value(P *p, Json *v, int depth) {
    if (depth > MAX_DEPTH || ++p->nodes > MAX_NODES) return 0;
    memset(v, 0, sizeof *v);
    ws(p);
    if (p->s >= p->end) return 0;
    char c = *p->s;
    if (c == '{' || c == '[') { p->s++; return parse_list(p, v, depth, c == '{'); }
    if (c == '"') { p->s++; v->type = J_STR; return (v->str = parse_string(p, &v->len)) != NULL; }
    if (p->end - p->s >= 4 && !memcmp(p->s, "true", 4)) { p->s += 4; v->type = J_BOOL; v->b = 1; return 1; }
    if (p->end - p->s >= 5 && !memcmp(p->s, "false", 5)) { p->s += 5; v->type = J_BOOL; return 1; }
    if (p->end - p->s >= 4 && !memcmp(p->s, "null", 4)) { p->s += 4; v->type = J_NULL; return 1; }
    if (c == '-' || (c >= '0' && c <= '9')) {        // strict JSON number
        const char *q = p->s;
        if (*q == '-') q++;
        if (q >= p->end) return 0;
        if (*q == '0') q++;
        else if (*q >= '1' && *q <= '9') while (q < p->end && *q >= '0' && *q <= '9') q++;
        else return 0;
        if (q < p->end && *q == '.') { q++; const char *d = q; while (q < p->end && *q >= '0' && *q <= '9') q++; if (q == d) return 0; }
        if (q < p->end && (*q == 'e' || *q == 'E')) {
            q++;
            if (q < p->end && (*q == '+' || *q == '-')) q++;
            const char *d = q;
            while (q < p->end && *q >= '0' && *q <= '9') q++;
            if (q == d) return 0;
        }
        char tmp[64];
        size_t n = (size_t)(q - p->s);
        if (n >= sizeof tmp) return 0;
        memcpy(tmp, p->s, n);
        tmp[n] = 0;
        v->type = J_NUM;
        v->num = strtod(tmp, NULL);
        if (!isfinite(v->num)) return 0;
        p->s = q;
        return 1;
    }
    return 0;
}

Json *json_parse(const char *text, size_t n) {
    if (n > 1024 * 1024) return NULL;
    // room for every string (at most 4x as UTF-8) plus every node and key pointer
    P p = {.s = text, .end = text + n, .cap = n * 4 + (size_t)MAX_NODES * (sizeof(Json) + sizeof(char *) + 16) + 4096};
    p.arena = malloc(p.cap);
    if (!p.arena) return NULL;
    Json *root = grab(&p, sizeof *root);   // first thing in the block, so json_free can free it
    if (!root || !parse_value(&p, root, 0)) { free(p.arena); return NULL; }
    ws(&p);
    if (p.s != p.end) { free(p.arena); return NULL; }
    return root;
}

void json_free(Json *root) { free(root); }

Json *json_get(const Json *o, const char *key) {
    if (!o || o->type != J_OBJ) return NULL;
    for (size_t i = 0; i < o->len; i++) if (!strcmp(o->keys[i], key)) return &o->items[i];
    return NULL;
}
const char *json_str(const Json *o, const char *key) {
    const Json *v = json_get(o, key);
    return v && v->type == J_STR ? v->str : NULL;
}
int json_num(const Json *o, const char *key, double *out) {
    const Json *v = json_get(o, key);
    if (!v || v->type != J_NUM) return 0;
    *out = v->num;
    return 1;
}
int json_int(const Json *o, const char *key, int64_t *out) {
    double d;
    if (!json_num(o, key, &d) || d != floor(d) || fabs(d) > 9007199254740991.0) return 0;
    *out = (int64_t)d;
    return 1;
}

// ------------------------------------------------------------------------------- writing
void buf_init(Buf *b) { memset(b, 0, sizeof *b); }
void buf_free(Buf *b) { free(b->p); memset(b, 0, sizeof *b); }
void buf_add(Buf *b, const char *s, size_t n) {
    if (b->failed) return;
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap : 256;
        while (b->len + n + 1 > cap) cap *= 2;
        char *np = realloc(b->p, cap);
        if (!np) { b->failed = 1; return; }
        b->p = np;
        b->cap = cap;
    }
    memcpy(b->p + b->len, s, n);
    b->len += n;
    b->p[b->len] = 0;
}
void buf_puts(Buf *b, const char *s) { buf_add(b, s, strlen(s)); }
void buf_printf(Buf *b, const char *fmt, ...) {
    char tmp[512];
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(tmp, sizeof tmp, fmt, ap);
    va_end(ap);
    if (n < 0) { b->failed = 1; return; }
    if ((size_t)n < sizeof tmp) { buf_add(b, tmp, (size_t)n); return; }
    char *big = malloc((size_t)n + 1);
    if (!big) { b->failed = 1; return; }
    va_start(ap, fmt);
    vsnprintf(big, (size_t)n + 1, fmt, ap);
    va_end(ap);
    buf_add(b, big, (size_t)n);
    free(big);
}

// JSON.stringify's escaping: " \ and control characters; everything else as-is (UTF-8)
void buf_js_string(Buf *b, const char *s, size_t n) {
    buf_add(b, "\"", 1);
    size_t start = 0;
    for (size_t i = 0; i < n; i++) {
        unsigned char c = (unsigned char)s[i];
        const char *esc = NULL;
        char u[8];
        if (c == '"') esc = "\\\"";
        else if (c == '\\') esc = "\\\\";
        else if (c == '\b') esc = "\\b";
        else if (c == '\f') esc = "\\f";
        else if (c == '\n') esc = "\\n";
        else if (c == '\r') esc = "\\r";
        else if (c == '\t') esc = "\\t";
        else if (c < 0x20) { snprintf(u, sizeof u, "\\u%04x", c); esc = u; }
        if (!esc) continue;
        buf_add(b, s + start, i - start);
        buf_puts(b, esc);
        start = i + 1;
    }
    buf_add(b, s + start, n - start);
    buf_add(b, "\"", 1);
}

// JavaScript's Number -> string: the shortest digits that read back as the same number,
// in plain decimal between 1e-7 and 1e21, otherwise with an exponent like 1e+21.
void buf_js_number(Buf *b, double v) {
    if (!isfinite(v)) { buf_puts(b, "null"); return; }
    if (v == 0) { buf_puts(b, "0"); return; }   // -0 prints as 0 too
    char tmp[40];
    int prec = 1;
    for (; prec <= 17; prec++) {
        snprintf(tmp, sizeof tmp, "%.*e", prec - 1, v);
        if (strtod(tmp, NULL) == v) break;
    }
    // tmp is like "-1.2345e+02": pull out the digits and the exponent
    char digits[24];
    int nd = 0, neg = 0, exp10;
    const char *q = tmp;
    if (*q == '-') { neg = 1; q++; }
    for (; *q && *q != 'e'; q++) if (*q != '.') digits[nd++] = *q;
    exp10 = atoi(q + 1);
    while (nd > 1 && digits[nd - 1] == '0') nd--;   // no trailing zeros
    digits[nd] = 0;
    int k = nd, n = exp10 + 1;                      // the ECMAScript names: digits k, point after n
    if (neg) buf_add(b, "-", 1);
    if (k <= n && n <= 21) {                        // 123, 1200
        buf_add(b, digits, (size_t)k);
        for (int i = 0; i < n - k; i++) buf_add(b, "0", 1);
    } else if (0 < n && n <= 21) {                  // 12.34
        buf_add(b, digits, (size_t)n);
        buf_add(b, ".", 1);
        buf_add(b, digits + n, (size_t)(k - n));
    } else if (-6 < n && n <= 0) {                  // 0.00123
        buf_add(b, "0.", 2);
        for (int i = 0; i < -n; i++) buf_add(b, "0", 1);
        buf_add(b, digits, (size_t)k);
    } else {                                        // 1.5e+21, 1e-7
        buf_add(b, digits, 1);
        if (k > 1) { buf_add(b, ".", 1); buf_add(b, digits + 1, (size_t)(k - 1)); }
        buf_printf(b, "e%c%d", n - 1 < 0 ? '-' : '+', abs(n - 1));
    }
}

void buf_json(Buf *b, const Json *v) {
    switch (v->type) {
    case J_NULL: buf_puts(b, "null"); break;
    case J_BOOL: buf_puts(b, v->b ? "true" : "false"); break;
    case J_NUM: buf_js_number(b, v->num); break;
    case J_STR: buf_js_string(b, v->str, v->len); break;
    case J_ARR:
        buf_add(b, "[", 1);
        for (size_t i = 0; i < v->len; i++) { if (i) buf_add(b, ",", 1); buf_json(b, &v->items[i]); }
        buf_add(b, "]", 1);
        break;
    case J_OBJ:
        buf_add(b, "{", 1);
        for (size_t i = 0; i < v->len; i++) {
            if (i) buf_add(b, ",", 1);
            buf_js_string(b, v->keys[i], strlen(v->keys[i]));
            buf_add(b, ":", 1);
            buf_json(b, &v->items[i]);
        }
        buf_add(b, "}", 1);
        break;
    }
}

long utf16_len(const char *s, size_t n) {
    long units = 0;
    for (size_t i = 0; i < n;) {
        unsigned char c = (unsigned char)s[i];
        int len = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : (c >> 3) == 30 ? 4 : 0;
        if (!len || i + (size_t)len > n) return -1;
        unsigned cp = len == 1 ? c : len == 2 ? c & 31u : len == 3 ? c & 15u : c & 7u;
        for (int k = 1; k < len; k++) {
            unsigned char cc = (unsigned char)s[i + (size_t)k];
            if ((cc >> 6) != 2) return -1;
            cp = cp << 6 | (cc & 63u);
        }
        if ((len == 2 && cp < 0x80) || (len == 3 && cp < 0x800) || (len == 4 && (cp < 0x10000 || cp > 0x10FFFF)) ||
            (cp >= 0xD800 && cp <= 0xDFFF))
            return -1;                                  // overlong, out of range, or a lone half
        units += cp >= 0x10000 ? 2 : 1;
        i += (size_t)len;
    }
    return units;
}
