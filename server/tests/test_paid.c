// test_paid.c - the paid rules: login, the 24-hour rule, TEST checkout, stamps, paid posts only
// with a stamp, takeover, and "paid" profiles only with a live paid account.
#include "helpers.h"

#include "../app/checks/jstext.h"
#include "../app/config.h"
#include "../app/members/members.h"
#include "../app/paid/accounts.h"
#include "../app/paid/checkout.h"
#include "../app/paid/stamps.h"
#include "../app/posts/posts.h"
#include "../app/zones/zones.h"

// a signed post as the app makes it (post-signing.ts), written into `out`
static void make_post(const TKey *k, const char *kind, double lat, double lng, int64_t created, char *out, size_t cap, char id[33]) {
    int64_t life = !strcmp(kind, "pixel") ? CFG_LIFE_PIXEL_MS : !strcmp(kind, "icon") ? CFG_LIFE_ICON_MS : CFG_LIFE_ZONE_MS;
    const char *image = "data:image/png;base64,AAAA";
    char a[48], b[48], ih[65], text[1024], sig[90];
    js_to_fixed6(lat, a);
    js_to_fixed6(lng, b);
    sha256_hex(image, strlen(image), ih);
    int pixel = !strcmp(kind, "pixel");
    int n = snprintf(text, sizeof text, "gfmap-post-1\n%s\n%s,%s\nhello\n%s\n%lld\n%lld\nviewer1#1234ab\n\n%s", kind, a, b, pixel ? "" : ih,
                     (long long)created, (long long)(created + life), k->pub);
    char h[65];
    sha256_hex(text, (size_t)n, h);
    memcpy(id, h, 32);
    id[32] = 0;
    t_sign(k, text, (size_t)n, sig);
    snprintf(out, cap,
             "{\"rid\":1,\"post\":{\"kind\":\"%s\",\"at\":{\"lat\":%.17g,\"lng\":%.17g}%s%s%s,\"id\":\"%s\",\"comment\":\"hello\","
             "\"createdAt\":%lld,\"expiresAt\":%lld,\"author\":{\"key\":\"%s\",\"name\":\"viewer1#1234ab\",\"avatar\":null},"
             "\"sig\":\"%s\",\"work\":%lld}}",
             kind, lat, lng, pixel ? "" : ",\"imageUrl\":\"", pixel ? "" : image, pixel ? "" : "\",\"paymentId\":\"pending\"", id,
             (long long)created, (long long)(created + life), k->pub, sig, t_solve(id));
}

static void signed_req(const TKey *k, const char *head, const char *middle, int64_t at, char *out, size_t cap) {
    char text[512], sig[90];
    int n = snprintf(text, sizeof text, "%s\n%s%s%lld\n%s", head, middle, *middle ? "\n" : "", (long long)at, k->pub);
    t_sign(k, text, (size_t)n, sig);
    snprintf(out, cap, "\"at\":%lld,\"key\":\"%s\",\"sig\":\"%s\"", (long long)at, k->pub, sig);
}

int main(void) {
    t_fresh_db();
    TKey buyer, lurker;
    t_key(&buyer, 1);
    t_key(&lurker, 2);
    int64_t now = now_ms();
    static char msg[8192];
    char id[33], pid[33], req[400], mid[200];

    // a free pixel, then an icon on top of it
    make_post(&buyer, "pixel", 34.0141, -118.2879, now - 1000, msg, sizeof msg, pid);
    CHECK(!strcmp(t_call(on_post, msg), "ok,\"id\":\"" "") || !strncmp(t_last_reply, "ok", 2), "free pixel accepted");
    make_post(&buyer, "icon", 34.0141, -118.28789, now, msg, sizeof msg, id);
    CHECK(!strcmp(t_call(on_post, msg), "no:not-paid"), "icon without a stamp refused");

    snprintf(mid, sizeof mid, "%s\nicon\n300", id);
    signed_req(&buyer, "gfmap-checkout-1", mid, now, req, sizeof req);
    static char co[1024];
    snprintf(co, sizeof co, "{\"rid\":2,\"postId\":\"%s\",\"kind\":\"icon\",\"cents\":300,%s}", id, req);
    CHECK(!strcmp(t_call(on_checkout, co), "no:no-account"), "buying needs the paid login");

    signed_req(&buyer, "gfmap-paid-signin-1", "", now, req, sizeof req);
    snprintf(msg, sizeof msg, "{\"rid\":3,%s}", req);
    CHECK(strstr(t_call(on_paid_signin, msg), "\"t\":\"account\"") != NULL, "TEST paid sign-in");
    PaidAccountRow acc;
    CHECK(db_paid_account_get(buyer.pub, &acc) && acc.until - acc.signed_in == CFG_PAID_GRACE_MS && !acc.bought, "24-hour countdown starts");

    snprintf(mid, sizeof mid, "%s\nicon\n299", id);
    signed_req(&buyer, "gfmap-checkout-1", mid, now, req, sizeof req);
    snprintf(msg, sizeof msg, "{\"rid\":4,\"postId\":\"%s\",\"kind\":\"icon\",\"cents\":299,%s}", id, req);
    CHECK(!strcmp(t_call(on_checkout, msg), "no:bad-price"), "wrong price refused");
    CHECK(strstr(t_call(on_checkout, co), "\"stamp\":{\"t\":\"ad\"") != NULL, "TEST checkout gives a stamp");
    PaidAdRow ad;
    CHECK(db_paid_ad_get(id, &ad) && ad.cents == 300 && ad.test == 1 && !strncmp(ad.payment, "test_", 5), "paid_ads row written");
    Buf st;
    buf_init(&st);
    stamp_ad_text(&st, id, &ad);
    CHECK(sig_check(server_key_public(), ad.sig, st.p, st.len), "the stamp is the server's signature");
    buf_free(&st);
    CHECK(db_paid_account_get(buyer.pub, &acc) && acc.until == CFG_STAYS && acc.bought, "a purchase keeps the account");
    CHECK(!strncmp(t_call(on_checkout, co), "ok", 2), "paying twice for the same post returns the same stamp");

    CHECK(strstr(t_call(on_post, msg[0] ? (make_post(&buyer, "icon", 34.0141, -118.28789, now, msg, sizeof msg, id), msg) : msg),
                 "\"takenOver\":1") != NULL,
          "stamped icon accepted, the pixel under it is gone");
    char set[32] = "a:702,1636";
    CHECK(!db_item_meta(set, pid, NULL, NULL, NULL, NULL) && db_deleted_has(pid, now), "taken-over pixel deleted for good");
    char *json = db_item_get(set, id, NULL);
    CHECK(json && strstr(json, ad.payment), "the saved post carries the server's payment id, not the phone's");
    Buf env;
    buf_init(&env);
    stamp_for_item(&env, "icon", id, buyer.pub, json ? json : "", now);
    CHECK(strstr(env.p ? env.p : "", "\"t\":\"ad\"") != NULL, "items going to phones carry the stamp");
    buf_free(&env);
    free(json);

    // someone else can't use that stamp for their own post with the same id
    snprintf(mid, sizeof mid, "%s\nicon\n300", id);
    signed_req(&lurker, "gfmap-checkout-1", mid, now, req, sizeof req);
    snprintf(msg, sizeof msg, "{\"rid\":5,\"postId\":\"%s\",\"kind\":\"icon\",\"cents\":300,%s}", id, req);
    signed_req(&lurker, "gfmap-paid-signin-1", "", now, req, sizeof req);
    static char si[600];
    snprintf(si, sizeof si, "{\"rid\":6,%s}", req);
    t_call(on_paid_signin, si);
    CHECK(!strcmp(t_call(on_checkout, msg), "no:taken"), "another buyer can't take a paid post's stamp");

    // profiles: "paid" needs a live paid account
    char zid[33] = "0123456789abcdef0123456789abcdef";
    snprintf(msg, sizeof msg, "{\"id\":\"%s\",\"name\":\"Coliseum\",\"coordinates\":[{\"lat\":34.01,\"lng\":-118.29},{\"lat\":34.02,\"lng\":-118.29},{\"lat\":34.02,\"lng\":-118.28}],\"createdAt\":%lld,\"admin\":\"%s\"",
             zid, (long long)now, buyer.pub);
    char ztext[512], zsig[90];
    int zn = snprintf(ztext, sizeof ztext, "[\"profile-zone/v1\",\"%s\",\"Coliseum\",[[34.01,-118.29],[34.02,-118.29],[34.02,-118.28]],%lld,\"%s\"]",
                      zid, (long long)now, buyer.pub);
    t_sign(&buyer, ztext, (size_t)zn, zsig);
    static char zmsg[9000];
    snprintf(zmsg, sizeof zmsg, "{\"rid\":7,\"zone\":%s,\"sig\":\"%s\"}}", msg, zsig);
    CHECK(!strcmp(t_call(on_zone, zmsg), "ok"), "admin zone saved");

    t_now = now + 25 * CFG_HOUR_MS;   // a day later
    CHECK(!paid_account_live(lurker.pub, t_now), "no purchase in 24 h: the paid account is gone");
    CHECK(paid_account_live(buyer.pub, t_now), "the buyer's account stays");
    for (int who = 0; who < 2; who++) {
        const TKey *k = who ? &lurker : &buyer;
        char mt[512], ms[90];
        int mn = snprintf(mt, sizeof mt, "[\"zone-member/v2\",\"%s\",\"%s\",\"viewer1#1234ab\",null,\"\",true,%lld,9007199254740991]", zid, k->pub,
                          (long long)t_now);
        t_sign(k, mt, (size_t)mn, ms);
        snprintf(msg, sizeof msg,
                 "{\"rid\":8,\"member\":{\"zoneId\":\"%s\",\"key\":\"%s\",\"name\":\"viewer1#1234ab\",\"avatar\":null,\"bio\":\"\",\"paid\":true,"
                 "\"joinedAt\":%lld,\"expiresAt\":9007199254740991,\"sig\":\"%s\"}}",
                 zid, k->pub, (long long)t_now, ms);
        const char *r = t_call(on_member, msg);
        CHECK(who ? !strcmp(r, "no:not-paid") : !strcmp(r, "ok"), who ? "\"paid\" without an account refused" : "paid profile joins");
    }
    char mset[40];
    snprintf(mset, sizeof mset, "m:%s", zid);
    json = db_item_get(mset, buyer.pub, NULL);
    buf_init(&env);
    stamp_for_item(&env, "member", buyer.pub, buyer.pub, json ? json : "", t_now);
    CHECK(env.p && strstr(env.p, "\"t\":\"account\""), "paid profile carries the account stamp");
    buf_free(&env);
    free(json);
    return DONE("test_paid");
}
