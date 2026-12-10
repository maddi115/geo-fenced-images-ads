// accounts.c - see accounts.h
#include "accounts.h"

#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "stamps.h"

int paid_account_live(const char *key, int64_t now) {
    PaidAccountRow a;
    return db_paid_account_get(key, &a) && a.until > now;
}

void paid_account_bought(const char *key, int64_t now) {
    PaidAccountRow a;
    if (!db_paid_account_get(key, &a)) return;
    if (!a.bought) a.bought = now;
    a.until = CFG_STAYS;          // bought something: the account stays
    db_paid_account_put(key, &a);
}

void paid_accounts_tidy(int64_t now) { db_paid_accounts_drop_expired(now); }

// TEST sign-in, signed by the person's key: gfmap-paid-signin-1\n<at>\n<key>
// Phase 5: a Google sign-in token is checked here instead, and test becomes 0.
void on_paid_signin(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const char *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig)) return reply_no(c, rid, "bad-format");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-paid-signin-1\n%lld\n%s", (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    if (!paid_account_live(key, now)) {
        PaidAccountRow a = {.signed_in = now, .until = now + CFG_PAID_GRACE_MS, .bought = 0, .test = 1};
        db_paid_account_put(key, &a);
    }
    Buf b;
    buf_init(&b);
    buf_puts(&b, ",\"account\":");
    stamp_account_json(&b, key, now);
    reply_ok(c, rid, b.p);
    buf_free(&b);
}
