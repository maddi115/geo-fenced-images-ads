// stamps.c - see stamps.h
#include "stamps.h"

#include <string.h>

#include "../checks/signing.h"
#include "accounts.h"

void stamp_ad_text(Buf *b, const char *post_id, const PaidAdRow *ad) {
    buf_printf(b, "gfmap-paid-ad-1\n%s\n%s\n%lld\n%lld\n%d", post_id, ad->kind, (long long)ad->cents, (long long)ad->at, ad->test ? 1 : 0);
}

void stamp_account_text(Buf *b, const char *key, int64_t until, int test) {
    buf_printf(b, "gfmap-paid-account-1\n%s\n%lld\n%d", key, (long long)until, test ? 1 : 0);
}

static void ad_json(Buf *b, const char *post_id, const PaidAdRow *ad) {
    buf_printf(b, "{\"t\":\"ad\",\"postId\":\"%s\",\"kind\":\"%s\",\"cents\":%lld,\"at\":%lld,\"test\":%s,\"sig\":\"%s\"}", post_id,
               ad->kind, (long long)ad->cents, (long long)ad->at, ad->test ? "true" : "false", ad->sig);
}

int stamp_account_json(Buf *b, const char *key, int64_t now) {
    PaidAccountRow a;
    if (!db_paid_account_get(key, &a) || a.until <= now) return 0;
    Buf t;
    buf_init(&t);
    stamp_account_text(&t, key, a.until, a.test);
    char sig[90];
    server_sign(t.p, t.len, sig);
    buf_free(&t);
    buf_printf(b, "{\"t\":\"account\",\"key\":\"%s\",\"until\":%lld,\"test\":%s,\"sig\":\"%s\"}", key, (long long)a.until,
               a.test ? "true" : "false", sig);
    return 1;
}

void stamp_for_item(Buf *b, const char *kind, const char *id, const char *author, const char *json, int64_t now) {
    if (!strcmp(kind, "icon") || !strcmp(kind, "zone")) {
        PaidAdRow ad;
        if (db_paid_ad_get(id, &ad) && !strcmp(ad.kind, kind) && !strcmp(ad.buyer, author)) {
            buf_puts(b, ",\"stamp\":");
            ad_json(b, id, &ad);
        }
    } else if (!strcmp(kind, "member") && strstr(json, "\"paid\":true")) {
        // (a string inside the JSON can't hold "paid":true unescaped, so this only finds the field)
        Buf s;
        buf_init(&s);
        if (stamp_account_json(&s, author, now)) {
            buf_puts(b, ",\"stamp\":");
            buf_add(b, s.p, s.len);
        }
        buf_free(&s);
    }
}

void stamp_ad_json(Buf *b, const char *post_id, const PaidAdRow *ad) { ad_json(b, post_id, ad); }
