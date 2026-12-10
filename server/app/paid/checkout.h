// checkout.h - buying a paid ad. TEST mode now: no money moves, the stamp says test.
// Phase 5 swaps the inside for Stripe (and adds webhooks.c); the stamp stays the same.
#pragma once
#include "../server.h"

void on_checkout(Conn *c, const Json *m);
