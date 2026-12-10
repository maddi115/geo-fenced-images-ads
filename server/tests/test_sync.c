// test_sync.c - fingerprints match the app's JavaScript; map squares; squeezing
#include "helpers.h"

#include <zlib.h>

#include "../app/sync/areas.h"
#include "../app/sync/live.h"
#include "../app/sync/negentropy.h"
#include "../app/sync/snapshot.h"

int main(void) {
    t_fresh_db();
    // the same 40 items JavaScript fingerprinted in tests/vectors/make-vectors.mjs
    db_begin();
    for (int i = 0; i < 40; i++) {
        char name[16], id[65];
        snprintf(name, sizeof name, "item%d", i);
        sha256_hex(name, strlen(name), id);
        id[32] = 0;
        // item_save gives versions 1,2,3...; the vector uses i*3+1, so bump the counter in between
        for (int k = 0; k < (i ? 2 : 0); k++) db_item_put("scratch", "x", "pixel", "k", 0, 1, "{}");
        int64_t v = db_item_put("a:1,1", id, "pixel", "k", 0, 9e15, "{}");
        CHECK(v == i * 3 + 1, "versions count up");
    }
    db_commit();
    SetPrint p;
    set_print("a:1,1", &p);
    const char *want[16] = {"9571b385596e0fcc", "297a4b9ebabce7f9", "eb0e5d5090f6b9f4", "0885c6aa4ca1b643", "69c4a8afb194ab00",
                            "79290f7578d7cab4", "8ef6296d480a8bf6", "996a6609a6ab52ac", "", "7ada1664e781a115", "ec336e6fb1c0aeac",
                            "", "c4ae94587597e11d", "1b261e90915a95b8", "6de5cb788bf1bc07", "4571338687d42159"};
    int same = 1;
    for (int i = 0; i < 16; i++) same &= !strcmp(p.fp[i], want[i]);
    CHECK(same, "bucket fingerprints match JavaScript");
    CHECK(!strcmp(p.total, "4e7f766c52e22d6b63fcad7c463fc5d6") && p.count == 40, "whole-set fingerprint matches");

    // map squares
    char a[AREA_NAME];
    area_of(34.0141, -118.2879, a);
    CHECK(!strcmp(a, "a:702,1636"), "Coliseum square");
    CHECK(area_name_ok("a:702,1636") && !area_name_ok("a:0702,1635") && !area_name_ok("a:4096,1") && !area_name_ok("a:1,1x"),
          "square names: one spelling, in range");
    CHECK(set_name_ok("zones") && set_name_ok("m:0123456789abcdef0123456789abcdef") && !set_name_ok("m:xyz") && !set_name_ok("posts"),
          "set names");
    char out[20][AREA_NAME];
    CHECK(areas_in_box(0.1, 0.1, 0.1 + 3.0 / 4096, 0.1 + 3.0 / 4096, out, 16) == 16 && areas_in_box(0.1, 0.1, 0.11, 0.11, out, 16) == -1,
          "a zone ad covers at most 16 squares");

    // deflate-raw comes back out the same
    char text[20000];
    for (size_t i = 0; i < sizeof text; i++) text[i] = "geofence "[i % 9];
    size_t zn;
    uint8_t *z = deflate_raw(text, sizeof text, &zn);
    char back[20000];
    uLongf bn = sizeof back;
    z_stream s = {0};
    inflateInit2(&s, -15);
    s.next_in = z; s.avail_in = (uInt)zn; s.next_out = (Bytef *)back; s.avail_out = (uInt)bn;
    int r = inflate(&s, Z_FINISH);
    inflateEnd(&s);
    CHECK(z && r == Z_STREAM_END && s.total_out == sizeof text && !memcmp(back, text, sizeof text) && zn < 200, "deflate-raw round trip");
    free(z);

    // removing an item, run-out items
    item_remove("a:1,1", "nope");
    CHECK(db_count("a:1,1") == 40, "removing a missing item changes nothing");
    return DONE("test_sync");
}
