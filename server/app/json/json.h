// json.h - reads JSON messages, and writes JSON + numbers EXACTLY like the browser's
// JSON.stringify, so the text we rebuild for a signature check matches what the app signed.
#pragma once
#include <stddef.h>
#include <stdint.h>

typedef enum { J_NULL, J_BOOL, J_NUM, J_STR, J_ARR, J_OBJ } JType;

typedef struct Json Json;
struct Json {
    JType type;
    int b;              // J_BOOL
    double num;         // J_NUM
    char *str;          // J_STR (UTF-8, unescaped, 0-terminated)
    size_t len;         // J_STR bytes / J_ARR + J_OBJ item count
    Json *items;        // J_ARR / J_OBJ values
    char **keys;        // J_OBJ keys
};

// Parse `text` (n bytes). All memory comes from one block: free it with json_free(root).
// Returns NULL on bad JSON, too deep (> 16 levels) or too big.
Json *json_parse(const char *text, size_t n);
void json_free(Json *root);

Json *json_get(const Json *obj, const char *key);              // NULL if missing / not an object
const char *json_str(const Json *obj, const char *key);       // NULL unless a string
int json_num(const Json *obj, const char *key, double *out);   // 1 if a number
int json_int(const Json *obj, const char *key, int64_t *out);  // 1 if a whole number (safe integer)

// ---- writing (a growing buffer) --------------------------------------------------------------
typedef struct { char *p; size_t len, cap; int failed; } Buf;
void buf_init(Buf *b);
void buf_free(Buf *b);
void buf_add(Buf *b, const char *s, size_t n);
void buf_puts(Buf *b, const char *s);
void buf_printf(Buf *b, const char *fmt, ...) __attribute__((format(printf, 2, 3)));
void buf_js_string(Buf *b, const char *s, size_t n);   // "..." escaped like JSON.stringify
void buf_js_number(Buf *b, double v);                  // like JS String(number)
void buf_json(Buf *b, const Json *v);                  // write a parsed value back out

// UTF-16 length of UTF-8 text (what JavaScript's .length counts). -1 if not valid UTF-8.
long utf16_len(const char *s, size_t n);
