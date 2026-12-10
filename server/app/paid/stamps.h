// stamps.h - THE rule: something is paid only if it carries a stamp signed by this server.
// Phones check the stamp with the server's public key and drop paid things without one,
// so nobody can fake a paid ad or a ★ PAID badge, and paid things never come from P2P.
//
//   ad stamp:      gfmap-paid-ad-1\n<post id>\n<kind>\n<cents>\n<at>\n<test 1/0>
//   account stamp: gfmap-paid-account-1\n<key>\n<until>\n<test 1/0>
#pragma once
#include "../json/json.h"
#include "../../app/db/db.h"

void stamp_ad_text(Buf *b, const char *post_id, const PaidAdRow *ad);
void stamp_account_text(Buf *b, const char *key, int64_t until, int test);
// ,"stamp":{...} for this item if it is paid (a paid ad, or a profile with paid:true and a live
// paid account). Nothing if not.
void stamp_for_item(Buf *b, const char *kind, const char *id, const char *author, const char *json, int64_t now);
// {"t":"account",...} for a key with a live paid account, or nothing
int stamp_account_json(Buf *b, const char *key, int64_t now);
void stamp_ad_json(Buf *b, const char *post_id, const PaidAdRow *ad);   // {"t":"ad",...}
