// p2p.h - the server's part of P2P (Phase 4b). Phones do the real work (src/p2p/); the server:
//   intro.c     rooms: who is on which zone page / map square; passes WebRTC setup messages
//               between phones when the public Nostr relays don't work
//   seed.c      picks about 2 phones per room to share the room's data with newcomers
//   fallback.c  last resort: passes messages between phones that can't link up directly
//   mailbox.c   keeps encrypted chat messages + pokes for people who are offline
//   proof.c     signs "this set had N items with fingerprint F" so phones can trust each other's copies
#pragma once
#include "../server.h"

#define ROOM_NAME 80

void on_room_join(Conn *c, const Json *m);
void on_room_leave(Conn *c, const Json *m);
void on_signal(Conn *c, const Json *m);
void on_relay(Conn *c, const Json *m);
void on_mail_put(Conn *c, const Json *m);
void on_mail_get(Conn *c, const Json *m);
void on_mail_ack(Conn *c, const Json *m);
void p2p_conn_closed(Conn *c);        // leaves every room
void p2p_tidy(int64_t now);           // once a minute: old mail

// shared by intro.c, seed.c, fallback.c
typedef struct {
    Conn *c;
    char peer[25];          // the phone's id for this visit
    char key[44];           // its signing key (who it is)
    char n[65];             // its Nostr key for this visit (hex), or ""
    int64_t at, joined, last_sent;
    char sig[90];
    int seeding;
} RoomMember;

typedef struct {
    char name[ROOM_NAME];
    int n, cap;
    RoomMember *m;
} Room;

Room *room_find(const char *name);
RoomMember *room_member(Room *r, const Conn *c);
RoomMember *room_peer(Room *r, const char *peer);
void seed_update(Room *r);            // seed.c: (re)pick the sharers after people come and go
int room_name_ok(const char *name);
