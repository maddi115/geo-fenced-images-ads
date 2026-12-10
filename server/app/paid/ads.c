// ads.c - see ads.h
#include "ads.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "../config.h"
#include "../sync/areas.h"
#include "../sync/live.h"

// half the icon's width at street level (225 px at zoom 16), in mercator units (takeover.ts)
#define ICON_HALF (225.0 / 2 / (256.0 * 65536.0))

int ad_paid(const PostInfo *p, PaidAdRow *out) {
    return db_paid_ad_get(p->id, out) && !strcmp(out->kind, p->kind) && !strcmp(out->buyer, p->key);
}

static int inside(double lat, double lng, const PostInfo *z) {
    int hit = 0;
    for (int i = 0, j = z->ncoords - 1; i < z->ncoords; j = i++) {
        double alat = z->coords[i][0], alng = z->coords[i][1], blat = z->coords[j][0], blng = z->coords[j][1];
        if ((alat > lat) != (blat > lat) && lng < (blng - alng) * (lat - alat) / (blat - alat) + alng) hit = !hit;
    }
    return hit;
}

int ad_covers(const PostInfo *ad, double lat, double lng) {
    if (!strcmp(ad->kind, "zone")) return inside(lat, lng, ad);
    if (!strcmp(ad->kind, "icon")) {
        double ax, ay, bx, by;
        merc(ad->lat, ad->lng, &ax, &ay);
        merc(lat, lng, &bx, &by);
        return fabs(ax - bx) <= ICON_HALF && fabs(ay - by) <= ICON_HALF;
    }
    return 0;
}

int ad_areas(const PostInfo *p, char out[][32], int max) {
    double x0, y0, x1, y1;
    if (!strcmp(p->kind, "icon")) {
        merc(p->lat, p->lng, &x0, &y0);
        return areas_in_box(x0 - ICON_HALF, y0 - ICON_HALF, x0 + ICON_HALF, y0 + ICON_HALF, out, max);
    }
    merc(p->coords[0][0], p->coords[0][1], &x0, &y0);
    x1 = x0;
    y1 = y0;
    for (int i = 1; i < p->ncoords; i++) {
        double x, y;
        merc(p->coords[i][0], p->coords[i][1], &x, &y);
        x0 = fmin(x0, x); x1 = fmax(x1, x); y0 = fmin(y0, y); y1 = fmax(y1, y);
    }
    return areas_in_box(x0, y0, x1, y1, out, max);
}

typedef struct { int n, cap; char (*ids)[48]; } Ids;
static void keep_id(void *ctx, const char *set, const char *id, int64_t v) {
    (void)set; (void)v;
    Ids *l = ctx;
    if (l->n == l->cap) {
        int cap = l->cap ? l->cap * 2 : 64;
        void *p = realloc(l->ids, (size_t)cap * sizeof *l->ids);
        if (!p) return;
        l->ids = p;
        l->cap = cap;
    }
    strcpy(l->ids[l->n++], id);
}

static PostInfo *load(const char *set, const char *id) {
    char *json = db_item_get(set, id, NULL);
    PostInfo *p = json ? malloc(sizeof *p) : NULL;
    if (p && !post_info_from_json(json, p)) { free(p); p = NULL; }
    free(json);
    return p;
}

int pixel_taken_over(const PostInfo *px, const char *set) {
    Ids l = {0};
    db_each_in_set(set, keep_id, &l);
    int taken = 0;
    for (int i = 0; i < l.n && !taken; i++) {
        char kind[16];
        int64_t created;
        if (!db_item_meta(set, l.ids[i], kind, NULL, &created, NULL) || !strcmp(kind, "pixel") || created <= px->created) continue;
        PostInfo *ad = load(set, l.ids[i]);
        PaidAdRow row;
        if (ad && ad_paid(ad, &row) && ad_covers(ad, px->lat, px->lng)) taken = 1;
        free(ad);
    }
    free(l.ids);
    return taken;
}

int ad_take_over(const PostInfo *ad, char sets[][32], int nsets) {
    int gone = 0;
    for (int s = 0; s < nsets; s++) {
        Ids l = {0};
        db_each_in_set(sets[s], keep_id, &l);
        for (int i = 0; i < l.n; i++) {
            char kind[16];
            int64_t created, expires;
            if (!db_item_meta(sets[s], l.ids[i], kind, NULL, &created, &expires) || strcmp(kind, "pixel") || created >= ad->created)
                continue;
            PostInfo *px = load(sets[s], l.ids[i]);
            if (px && ad_covers(ad, px->lat, px->lng)) {
                item_remove(sets[s], l.ids[i]);
                db_deleted_add(l.ids[i], expires);
                gone++;
            }
            free(px);
        }
        free(l.ids);
    }
    return gone;
}
