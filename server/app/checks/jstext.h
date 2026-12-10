// jstext.h - text rules that must match the app's JavaScript exactly:
// toFixed(6), String.trim(), .length (UTF-16), and the "name#1234tag" name check.
#pragma once
#include <stddef.h>

// like JavaScript's x.toFixed(6) (|x| < 1e21). out needs 40 bytes.
void js_to_fixed6(double x, char *out);
// Number(x.toFixed(6))
double js_round6(double x);
// String.prototype.trim(): returns the start, sets *n to the trimmed length
const char *js_trim(const char *s, size_t *n);
// isValidFullName() in src/identity/profile.ts: /^[A-Za-z0-9]{1,8}#\d{4}\S{1,4}$/u and .length <= 24
int js_valid_name(const char *s);
