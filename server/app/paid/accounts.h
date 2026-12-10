// accounts.h - paid accounts. TEST sign-in now (signed with the person's key); Google in Phase 5.
// The 24-hour rule: buy nothing within 24 hours and the paid account is deleted.
#pragma once
#include "../server.h"

int paid_account_live(const char *key, int64_t now);
void paid_account_bought(const char *key, int64_t now);   // a purchase keeps the account
void paid_accounts_tidy(int64_t now);                     // drop run-out accounts
void on_paid_signin(Conn *c, const Json *m);
