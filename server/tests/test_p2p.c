// test_p2p.c - the server's P2P helpers: rooms, introductions, seeders, the last-resort relay,
// and the mailbox for offline people.
#include "helpers.h"

#include "../app/p2p/p2p.h"

static void join(TConn *t, const TKey *k, const char *room, const char *peer, int64_t at) {
    char text[512], sig[90], msg[1024];
    int n = snprintf(text, sizeof text, "gfmap-peer-1\n%s\n%s\n\n%lld\n%s", room, peer, (long long)at, k->pub);
    t_sign(k, text, (size_t)n, sig);
    snprintf(msg, sizeof msg, "{\"room\":\"%s\",\"peer\":\"%s\",\"key\":\"%s\",\"n\":\"\",\"at\":%lld,\"sig\":\"%s\"}", room, peer, k->pub, (long long)at, sig);
    t_on(t, on_room_join, msg);
}

static void mail(const TKey *from, const char *to, const char *id, int64_t at, const char *box, char *out, size_t cap) {
    char h[65], text[512], sig[90];
    sha256_hex(box, strlen(box), h);
    int n = snprintf(text, sizeof text, "gfmap-mail-1\n%s\n%s\n%s\n%lld\n%s", id, from->pub, to, (long long)at, h);
    t_sign(from, text, (size_t)n, sig);
    snprintf(out, cap, "{\"rid\":1,\"mail\":{\"id\":\"%s\",\"from\":\"%s\",\"to\":\"%s\",\"at\":%lld,\"box\":\"%s\",\"sig\":\"%s\"}}", id, from->pub,
             to, (long long)at, box, sig);
}

static void signed_req(const TKey *k, const char *head, const char *middle, char *out, size_t cap) {
    int64_t at = now_ms();
    char text[2048], sig[90];
    int n = snprintf(text, sizeof text, "%s\n%s%s%lld\n%s", head, middle, *middle ? "\n" : "", (long long)at, k->pub);
    t_sign(k, text, (size_t)n, sig);
    snprintf(out, cap, "\"at\":%lld,\"key\":\"%s\",\"sig\":\"%s\"", (long long)at, k->pub, sig);
}

int main(void) {
    t_fresh_db();
    TKey ka, kb, kc;
    t_key(&ka, 11); t_key(&kb, 12); t_key(&kc, 13);
    TConn a = t_conn(), b = t_conn(), c = t_conn();
    const char *room = "zone:0123456789abcdef0123456789abcdef";
    int64_t now = now_ms();

    // ---- rooms
    join(&a, &ka, room, "peerAAAA", now - 10 * 60000);           // signed 10 minutes ago: refused
    CHECK(!room_find(room), "a stale 'I'm here' is refused");
    join(&a, &ka, room, "peerAAAA", now);
    const char *got = t_read(&a);
    CHECK(strstr(got, "\"t\":\"room\"") && strstr(got, "\"t\":\"seed\"") && strstr(got, "\"on\":true"), "first in the room: list + asked to seed");
    join(&b, &kb, room, "peerBBBB", now);
    got = t_read(&b);
    CHECK(strstr(got, "peerAAAA") && strstr(got, "\"on\":true"), "second gets the first, and seeds too (2 seeders)");
    CHECK(strstr(t_read(&a), "peerBBBB") != NULL, "the first hears about the second");
    join(&c, &kc, room, "peerCCCC", now);
    got = t_read(&c);
    CHECK(strstr(got, "peerAAAA") && strstr(got, "peerBBBB") && !strstr(got, "\"t\":\"seed\""), "third gets both, isn't a seeder");
    t_read(&a); t_read(&b);
    join(&c, &kc, room, "peerAAAA", now);                        // can't take another's id
    CHECK(room_find(room)->n == 3, "ids can't be taken over");

    // ---- introductions + last-resort relay
    char msg[16384];
    snprintf(msg, sizeof msg, "{\"room\":\"%s\",\"to\":\"peerBBBB\",\"data\":\"offer-123\"}", room);
    t_on(&a, on_signal, msg);
    CHECK(strstr(t_read(&b), "\"from\":\"peerAAAA\",\"data\":\"offer-123\"") && !t_read(&c)[0], "setup message reaches only its peer");
    snprintf(msg, sizeof msg, "{\"room\":\"%s\",\"data\":\"hello all\"}", room);
    t_on(&a, on_relay, msg);
    CHECK(strstr(t_read(&b), "hello all") && strstr(t_read(&c), "hello all") && !t_read(&a)[0], "relay reaches everyone else");
    snprintf(msg, sizeof msg, "{\"room\":\"zone:ffffffffffffffffffffffffffffffff\",\"to\":\"peerBBBB\",\"data\":\"x\"}");
    t_on(&a, on_signal, msg);
    CHECK(!t_read(&b)[0], "no passing messages into a room you're not in");

    // ---- someone leaves: the others hear it, a new seeder is picked
    p2p_conn_closed(a.c);
    t_drop(&a);
    got = t_read(&c);
    CHECK(strstr(got, "\"gone\":[\"peerAAAA\"]") && strstr(got, "\"on\":true"), "leaving is told, the third becomes a seeder");
    t_read(&b);

    // ---- mailbox
    char id[33] = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", id2[33] = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    mail(&kb, kc.pub, id, now, "sealed-box-1", msg, sizeof msg);
    t_on(&b, on_mail_put, msg);
    CHECK(!strcmp(t_last_reply, "ok"), "mail kept for someone");
    char req[512], full[1024];
    signed_req(&kc, "gfmap-mail-get-1", "", req, sizeof req);
    snprintf(full, sizeof full, "{\"rid\":2,%s}", req);
    t_on(&c, on_mail_get, full);
    got = t_read(&c);
    CHECK(strstr(t_last_reply, "\"count\":1") && strstr(got, "sealed-box-1"), "they get it when they ask");
    mail(&kb, kc.pub, id2, now, "sealed-box-2", msg, sizeof msg);
    t_on(&b, on_mail_put, msg);
    CHECK(strstr(t_read(&c), "sealed-box-2") != NULL, "after asking once, new mail comes live");
    char forged[16384];
    mail(&kb, kc.pub, "cccccccccccccccccccccccccccccccc", now, "box", forged, sizeof forged);
    char *f = strstr(forged, kb.pub);
    if (f) memcpy(f, ka.pub, 43);                                  // pretend it's from someone else
    t_on(&b, on_mail_put, forged);
    CHECK(!strcmp(t_last_reply, "no:bad-signature"), "can't send mail in someone else's name");
    signed_req(&kc, "gfmap-mail-ack-1", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", req, sizeof req);
    snprintf(full, sizeof full, "{\"rid\":3,\"ids\":[\"%s\",\"%s\"],%s}", id, id2, req);
    t_on(&c, on_mail_ack, full);
    signed_req(&kc, "gfmap-mail-get-1", "", req, sizeof req);
    snprintf(full, sizeof full, "{\"rid\":4,%s}", req);
    t_on(&c, on_mail_get, full);
    CHECK(strstr(t_last_reply, "\"count\":0") != NULL, "acknowledged mail is deleted");
    signed_req(&kb, "gfmap-mail-get-1", "", req, sizeof req);           // b asks for c's mail with b's key: gets b's own (none)
    snprintf(full, sizeof full, "{\"rid\":5,%s}", req);
    t_on(&b, on_mail_get, full);
    CHECK(strstr(t_last_reply, "\"count\":0") != NULL, "you only get your own mail");
    int refused = 0;
    for (int i = 0; i < 31; i++) {
        char mid[33];
        snprintf(mid, sizeof mid, "%032x", i + 100);
        mail(&kb, kc.pub, mid, now, "spam", msg, sizeof msg);
        t_on(&b, on_mail_put, msg);
        if (strcmp(t_last_reply, "ok")) refused++;
    }
    CHECK(refused >= 1, "more than 30 mails a minute is refused");
    return DONE("test_p2p");
}
