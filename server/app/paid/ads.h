// ads.h - paid ads (icons, zone images): a post of kind icon/zone is only accepted with a paid
// stamp for its id, and a paid ad deletes the older free red pixels under it (takeover,
// same rule as src/posts/takeover.ts).
#pragma once
#include "../posts/posts.h"
#include "../db/db.h"

// the stamp for this ad, if it was paid for by its author. 1 = paid
int ad_paid(const PostInfo *p, PaidAdRow *out);
int ad_covers(const PostInfo *ad, double lat, double lng);
// a new free pixel under a newer paid ad is refused
int pixel_taken_over(const PostInfo *px, const char *set);
// after a paid ad is saved: delete the older pixels under it. Returns how many.
int ad_take_over(const PostInfo *ad, char sets[][32], int nsets);
// the map squares an ad's picture covers (icon: its 225 px box at zoom 16; zone: its outline)
int ad_areas(const PostInfo *p, char out[][32], int max);
