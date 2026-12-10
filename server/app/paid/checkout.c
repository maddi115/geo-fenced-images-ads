// checkout.c - see checkout.h
#include "checkout.h"

#include <stdio.h>
#include <string.h>
#include <sys/random.h>

#include "../checks/fields.h"
#include "../checks/signing.h"
#include "../config.h"
#include "../db/db.h"
#include "../sync/live.h"
#include "accounts.h"
#include "stamps.h"

static void touch_profile(void *ctx, const char *set, const char *id, int64_t v) {
    (void)ctx; (void)v;
    item_touch(set, id);
}

// Signed by the buyer: gfmap-checkout-1\n<post id>\n<kind>\n<cents>\n<at>\n<key>
// The post is signed first (its id is fixed), then paid for, then sent with "post".
void on_checkout(Conn *c, const Json *m) {
    int64_t rid = 0, at = 0, cents = 0, now = now_ms();
    json_int(m, "rid", &rid);
    const char *id = json_str(m, "postId"), *kind = json_str(m, "kind"), *key = json_str(m, "key"), *sig = json_str(m, "sig");
    if (!field_hex32(id) || !kind || !json_int(m, "cents", &cents) || !json_int(m, "at", &at) || !is_key_text(key) || !is_sig_text(sig))
        return reply_no(c, rid, "bad-format");
    int64_t price = !strcmp(kind, "icon") ? CFG_PRICE_ICON : !strcmp(kind, "zone") ? CFG_PRICE_ZONE : -1;
    if (price < 0 || cents != price) return reply_no(c, rid, "bad-price");
    Buf t;
    buf_init(&t);
    buf_printf(&t, "gfmap-checkout-1\n%s\n%s\n%lld\n%lld\n%s", id, kind, (long long)cents, (long long)at, key);
    int good = signed_fresh(at, key, sig, t.p, t.len);
    buf_free(&t);
    if (!good) return reply_no(c, rid, "bad-signature");
    if (!paid_account_live(key, now)) return reply_no(c, rid, "no-account");   // buying needs the paid login

    PaidAdRow ad;
    if (db_paid_ad_get(id, &ad)) {                         // already paid (a retry): same stamp again
        if (strcmp(ad.buyer, key) || strcmp(ad.kind, kind)) return reply_no(c, rid, "taken");
    } else {
        if (!CFG_TEST_CHECKOUT) return reply_no(c, rid, "payments-off");
        // TEST: no money. Phase 5: create a Stripe Checkout session here, and write this row
        // only when Stripe's webhook says it was paid (paid/webhooks.c).
        uint8_t r[8];
        if (getrandom(r, sizeof r, 0) != (ssize_t)sizeof r) return reply_no(c, rid, "busy");
        memset(&ad, 0, sizeof ad);
        snprintf(ad.kind, sizeof ad.kind, "%s", kind);
        ad.cents = cents;
        ad.at = now;
        snprintf(ad.buyer, sizeof ad.buyer, "%s", key);
        ad.test = 1;
        snprintf(ad.payment, sizeof ad.payment, "test_%02x%02x%02x%02x%02x%02x%02x%02x", r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
        Buf st;
        buf_init(&st);
        stamp_ad_text(&st, id, &ad);
        server_sign(st.p, st.len, ad.sig);
        buf_free(&st);
        db_begin();
        db_paid_ad_put(id, &ad);
        paid_account_bought(key, now);
        db_each_by_author(key, "member", touch_profile, NULL);   // their profile's paid stamp changed
        db_commit();
    }
    Buf b;
    buf_init(&b);
    buf_printf(&b, ",\"paymentId\":\"%s\",\"stamp\":", ad.payment);
    stamp_ad_json(&b, id, &ad);
    reply_ok(c, rid, b.p);
    buf_free(&b);
}
