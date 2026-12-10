// test_checks.c - the parts that must match JavaScript exactly, against vectors JavaScript made.
#include "helpers.h"

#include "../app/checks/jstext.h"
#include "../app/checks/work.h"

int main(void) {
    // SHA-256 known answers (FIPS 180-4)
    char h[65];
    sha256_hex("abc", 3, h);
    CHECK(!strcmp(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"), "sha256 abc");
    sha256_hex("", 0, h);
    CHECK(!strcmp(h, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"), "sha256 empty");
    char big[1000];
    memset(big, 'a', sizeof big);
    sha256_hex(big, 1000, h);
    CHECK(!strcmp(h, "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"), "sha256 1000 a's");

    // Ed25519: RFC 8032 test 1 (empty message)
    const char *pub = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
    const char *sig = "5VZDAMNgrHKQhuLMgG6CioSHfx645dl02HPgZSJJAVVfuIIVkKM7rMYeOXAc-bRr0lv18FlbviRlUUFDjnoQCw";
    CHECK(sig_check(pub, sig, "", 0), "RFC 8032 signature checks");
    CHECK(!sig_check(pub, sig, "x", 1), "changed text fails");
    uint8_t raw[32];
    CHECK(!b64url_decode("11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURp", raw, 32), "base64url: only one spelling");

    // numbers and toFixed(6), against JavaScript itself (tests/vectors/numbers.txt)
    FILE *f = fopen(SRCDIR "/tests/vectors/numbers.txt", "r");
    CHECK(f != NULL, "vectors file");
    int n = 0, bad = 0;
    char kind[4], in[64], want[64];
    while (f && fscanf(f, "%3s %63s %63s", kind, in, want) == 3) {
        double v = strtod(in, NULL);
        char got[64];
        if (kind[0] == 'N') { Buf b; buf_init(&b); buf_js_number(&b, v); snprintf(got, sizeof got, "%s", b.p); buf_free(&b); }
        else js_to_fixed6(v, got);
        n++;
        if (strcmp(got, want)) { if (++bad < 5) printf("  %s %s: want %s got %s\n", kind, in, want, got); }
    }
    if (f) fclose(f);
    CHECK(n > 6000 && bad == 0, "numbers + toFixed(6) match JavaScript");

    // JSON: escapes like JSON.stringify, lone halves refused, round trip
    Buf b;
    buf_init(&b);
    buf_js_string(&b, "a\"b\\c\n\x01\xf0\x9f\x8d\x84", 11);
    CHECK(!strcmp(b.p, "\"a\\\"b\\\\c\\n\\u0001\xf0\x9f\x8d\x84\""), "string escapes");
    buf_free(&b);
    const char *src = "{\"a\":[1,2.5,-0,1e21,\"\\ud83c\\udf44\",true,null],\"b\":{\"c\":\"x\"}}";
    Json *j = json_parse(src, strlen(src));
    buf_init(&b);
    if (j) buf_json(&b, j);
    CHECK(j && !strcmp(b.p, "{\"a\":[1,2.5,0,1e+21,\"\xf0\x9f\x8d\x84\",true,null],\"b\":{\"c\":\"x\"}}"), "json round trip");
    buf_free(&b);
    json_free(j);
    CHECK(!json_parse("\"\\ud83c\"", 8), "lone surrogate refused");
    CHECK(!json_parse("[01]", 4) && !json_parse("{\"a\":1,}", 8) && !json_parse("[1] x", 5), "strict JSON");
    char deep[64];
    memset(deep, '[', 40);
    CHECK(!json_parse(deep, 40), "too deep refused");
    CHECK(utf16_len("\xf0\x9f\x8d\x84" "ab", 6) == 4, "UTF-16 length counts emoji as 2");
    CHECK(utf16_len("\xc0\x80", 2) < 0, "overlong UTF-8 refused");

    // trim + names (src/identity/profile.ts)
    size_t tn = strlen(" \t\xe3\x80\x80hi there\xc2\xa0\n");
    const char *ts = js_trim(" \t\xe3\x80\x80hi there\xc2\xa0\n", &tn);
    CHECK(tn == 8 && !strncmp(ts, "hi there", 8), "trim like JavaScript (incl. U+3000, U+00A0)");
    CHECK(js_valid_name("viewer1#1234ab") && js_valid_name("User12#0042\xf0\x9f\x8d\x84"), "good names");
    CHECK(!js_valid_name("viewer1#123ab") && !js_valid_name("toolongname#1234a") && !js_valid_name("viewer1#1234a b") &&
          !js_valid_name("viewer1#1234abcde"), "bad names");

    // puzzle
    long long nonce = t_solve("0123456789abcdef0123456789abcdef");
    CHECK(work_ok("0123456789abcdef0123456789abcdef", nonce, 18), "puzzle answer checks");
    CHECK(!work_ok("0123456789abcdef0123456789abcdef", -1, 18), "negative answer refused");
    return DONE("test_checks");
}
