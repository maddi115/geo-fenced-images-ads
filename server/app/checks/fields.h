// fields.h - small format checks the feature folders share (the app's zod rules)
#pragma once
#include <stdint.h>

#include "../json/json.h"

int field_int(const Json *v, int64_t *out);        // z.number().int().nonnegative(), a safe integer
int field_hex32(const char *s);                     // 32 lowercase hex
int field_latlng(const Json *v, double *lat, double *lng);
int field_data_image(const Json *v, long max);      // "data:image/...", at most `max` letters (-1 = any)
int field_text(const Json *v, long min, long max);  // a string of min..max letters (JavaScript count)
