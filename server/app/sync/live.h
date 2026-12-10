// live.h - the one way items are saved or removed: it also tells every phone watching that
// set, right away ("put" / "del").
#pragma once
#include "../server.h"

void on_watch(Conn *c, const Json *m);
int64_t item_save(const char *set, const char *id, const char *kind, const char *author,
                  int64_t created, int64_t expires, const char *json);
void item_remove(const char *set, const char *id);
// {"v":..,"item":..,"stamp":..} as phones get it (stamp only for paid things). 0 if missing.
int item_envelope(Buf *b, const char *set, const char *id);
void item_touch(const char *set, const char *id);   // same item, new version (its stamp changed)
