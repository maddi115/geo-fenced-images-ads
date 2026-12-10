// jstext.c - see jstext.h
#include "jstext.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../json/json.h"

// glibc prints a double's exact decimal value; we round that by hand the JavaScript way
// (a tie goes away from zero), where printf("%.6f") would round a tie to even.
void js_to_fixed6(double x, char *out) {
    if (!isfinite(x) || fabs(x) >= 1e21) { strcpy(out, "NaN"); return; }
    char exact[400];
    int neg = x < 0;
    snprintf(exact, sizeof exact, "%.80f", fabs(x));   // doubles below 1e21 have < 80 fraction digits that matter
    char *dot = strchr(exact, '.');
    size_t ilen = (size_t)(dot - exact);
    char digits[80];                                    // integer part + 6 decimals, as one number
    memcpy(digits, exact, ilen);
    memcpy(digits + ilen, dot + 1, 6);
    size_t nd = ilen + 6;
    int up = 0;
    if (dot[7] > '5') up = 1;
    else if (dot[7] == '5') up = 1;                     // exactly half or more: JavaScript rounds up
    if (up) {
        size_t i = nd;
        while (i > 0) {
            i--;
            if (digits[i] == '9') { digits[i] = '0'; continue; }
            digits[i]++;
            up = 0;
            break;
        }
    }
    char *o = out;
    if (neg) *o++ = '-';                                // JavaScript: x < 0 gives "-" + (-x).toFixed(6)
    if (up) *o++ = '1';                                 // 999.9999995 -> 1000.000000
    memcpy(o, digits, nd - 6);
    o += nd - 6;
    *o++ = '.';
    memcpy(o, digits + nd - 6, 6);
    o += 6;
    *o = 0;
}

double js_round6(double x) {
    char t[64];
    js_to_fixed6(x, t);
    return strtod(t, NULL);
}

// the characters String.prototype.trim() removes (WhiteSpace + LineTerminator)
static size_t space_at(const unsigned char *s, size_t left) {
    if (!left) return 0;
    unsigned c = s[0];
    if (c == ' ' || (c >= 0x09 && c <= 0x0D)) return 1;
    if (left >= 2 && c == 0xC2 && s[1] == 0xA0) return 2;                       // U+00A0
    if (left >= 3 && (c >> 4) == 14) {
        unsigned cp = (c & 15u) << 12 | (s[1] & 63u) << 6 | (s[2] & 63u);
        if (cp == 0x1680 || (cp >= 0x2000 && cp <= 0x200A) || cp == 0x2028 || cp == 0x2029 || cp == 0x202F ||
            cp == 0x205F || cp == 0x3000 || cp == 0xFEFF)
            return 3;
    }
    return 0;
}

const char *js_trim(const char *s, size_t *n) {
    const unsigned char *p = (const unsigned char *)s;
    size_t len = *n, k;
    while (len && (k = space_at(p, len))) { p += k; len -= k; }
    // keep everything up to the end of the last character that isn't a space
    size_t end = 0, i = 0;
    while (i < len) {
        if ((k = space_at(p + i, len - i))) { i += k; continue; }
        unsigned char c = p[i];
        i += c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : 4;
        end = i;
    }
    *n = end > len ? len : end;
    return (const char *)p;
}

int js_valid_name(const char *s) {
    size_t n = strlen(s);
    long units = utf16_len(s, n);
    if (units < 0 || units > 24) return 0;
    size_t i = 0;
    while (i < n && i < 9 && ((s[i] >= 'A' && s[i] <= 'Z') || (s[i] >= 'a' && s[i] <= 'z') || (s[i] >= '0' && s[i] <= '9'))) i++;
    if (i < 1 || i > 8 || i >= n || s[i] != '#') return 0;
    i++;
    for (int d = 0; d < 4; d++, i++) if (i >= n || s[i] < '0' || s[i] > '9') return 0;
    int chars = 0;                                       // then 1 to 4 characters that aren't spaces
    while (i < n) {
        size_t k = space_at((const unsigned char *)s + i, n - i);
        if (k) return 0;
        unsigned char c = (unsigned char)s[i];
        size_t len = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : 4;
        i += len;
        chars++;
    }
    return chars >= 1 && chars <= 4;
}
