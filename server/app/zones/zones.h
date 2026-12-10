// zones.h - profile zones: busy places drawn by the admin (src/profiles/zones/zone-types.ts)
#pragma once
#include "../server.h"

void on_zone(Conn *c, const Json *m);
int zone_exists(const char *id);
