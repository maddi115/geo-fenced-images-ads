// areas.c - see areas.h. Same mercator math as src/posts/takeover.ts.
#include "areas.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../gen/protocol.h"

#define TILES (1 << PROTO_AREA_ZOOM)

void merc(double lat, double lng, double *mx, double *my) {
    double s = sin(fmax(-85, fmin(85, lat)) * M_PI / 180);
    *mx = (lng + 180) / 360;
    *my = 0.5 - log((1 + s) / (1 - s)) / (4 * M_PI);
}

static int tile(double m) {
    int t = (int)floor(m * TILES);
    return t < 0 ? 0 : t >= TILES ? TILES - 1 : t;
}

void area_of(double lat, double lng, char out[AREA_NAME]) {
    double mx, my;
    merc(lat, lng, &mx, &my);
    snprintf(out, AREA_NAME, "a:%d,%d", tile(mx), tile(my));
}

int areas_in_box(double mx0, double my0, double mx1, double my1, char out[][AREA_NAME], int max) {
    int x0 = tile(fmin(mx0, mx1)), x1 = tile(fmax(mx0, mx1)), y0 = tile(fmin(my0, my1)), y1 = tile(fmax(my0, my1));
    if ((long)(x1 - x0 + 1) * (y1 - y0 + 1) > max) return -1;
    int n = 0;
    for (int x = x0; x <= x1; x++)
        for (int y = y0; y <= y1; y++) snprintf(out[n++], AREA_NAME, "a:%d,%d", x, y);
    return n;
}

int area_name_ok(const char *set) {
    int x, y, used = 0;
    if (sscanf(set, "a:%d,%d%n", &x, &y, &used) != 2 || set[used]) return 0;
    char back[AREA_NAME];
    snprintf(back, sizeof back, "a:%d,%d", x, y);    // one spelling only ("a:01,2" is refused)
    return x >= 0 && x < TILES && y >= 0 && y < TILES && !strcmp(back, set);
}
