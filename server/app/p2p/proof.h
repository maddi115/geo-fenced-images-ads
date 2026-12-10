// proof.h - the server's signed note "set S had N items with fingerprint F at time T".
// Phones pass it to each other (Phase 4b), so a peer can show it isn't hiding posts.
// Text signed: gfmap-proof-1\n<set>\n<count>\n<fp>\n<at>
#pragma once
#include "../server.h"
#include "../sync/negentropy.h"

void proof_json(Buf *b, const char *set, const SetPrint *p);   // {"count","fp","at","key","sig"}
