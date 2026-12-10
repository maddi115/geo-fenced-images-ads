// members.h - profiles people add to a zone with "Join zone" (src/profiles/members/member-types.ts)
#pragma once
#include "../server.h"

void on_member(Conn *c, const Json *m);
void on_leave(Conn *c, const Json *m);
