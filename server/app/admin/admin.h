// admin.h - admin keys, and the admin's tools: delete any post, delete all posts, delete a zone
#pragma once
#include "../server.h"

void admin_load(const char *file);     // ADMIN_KEYS (comma list) + one key per line in the file
void admin_list_json(Buf *b);          // ["key", ...] for the hello reply
void on_wipe(Conn *c, const Json *m);
void on_zone_delete(Conn *c, const Json *m);
