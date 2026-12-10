// fields.c - see fields.h
#include "fields.h"

#include <math.h>
#include <string.h>

int field_int(const Json *v, int64_t *out) {
    if (!v || v->type != J_NUM || v->num != floor(v->num) || v->num < 0 || v->num > 9007199254740991.0) return 0;
    *out = (int64_t)v->num;
    return 1;
}
int field_hex32(const char *s) {
    if (!s || strlen(s) != 32) return 0;
    for (int i = 0; i < 32; i++) if (!((s[i] >= '0' && s[i] <= '9') || (s[i] >= 'a' && s[i] <= 'f'))) return 0;
    return 1;
}
int field_latlng(const Json *v, double *lat, double *lng) {
    const Json *a = json_get(v, "lat"), *b = json_get(v, "lng");
    if (!a || !b || a->type != J_NUM || b->type != J_NUM) return 0;
    if (a->num < -90 || a->num > 90 || b->num < -180 || b->num > 180) return 0;
    *lat = a->num;
    *lng = b->num;
    return 1;
}
int field_data_image(const Json *v, long max) {
    if (!v || v->type != J_STR || strncmp(v->str, "data:image/", 11)) return 0;
    long n = utf16_len(v->str, v->len);
    return n >= 0 && (max < 0 || n <= max);
}
int field_text(const Json *v, long min, long max) {
    if (!v || v->type != J_STR) return 0;
    long n = utf16_len(v->str, v->len);
    return n >= min && n <= max;
}
