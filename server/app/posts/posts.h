// posts.h - free red pixels and paid ads (icons, zone images): checked exactly like the app's
// checkPost() in src/posts/post-signing.ts, then saved in their map squares.
#pragma once
#include "../server.h"

typedef struct {
    char kind[8];          // pixel / icon / zone
    double lat, lng;       // pixel, icon
    int ncoords;           // zone
    double coords[200][2];
    char id[33];
    char key[44];
    int64_t created, expires;
} PostInfo;

// Checks a post. NULL = good (out filled, *json_out = the clean post, malloc'd), else the reason.
const char *post_check(const Json *raw, int64_t now, PostInfo *out, char **json_out);
// Reads the PostInfo back from a saved post's JSON (for the takeover check)
int post_info_from_json(const char *json, PostInfo *out);

void on_post(Conn *c, const Json *m);
void on_delete(Conn *c, const Json *m);
