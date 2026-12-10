// fuzz_messages.c - throws random bytes at the JSON reader and at every message handler
// (make fuzz). Any crash or memory mistake stops it and saves the input that caused it.
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "../helpers.h"
#include "../../app/admin/admin.h"
#include "../../app/members/members.h"
#include "../../app/p2p/p2p.h"
#include "../../app/paid/accounts.h"
#include "../../app/paid/checkout.h"
#include "../../app/posts/posts.h"
#include "../../app/sync/live.h"
#include "../../app/sync/negentropy.h"
#include "../../app/zones/zones.h"

static void (*const handlers[])(Conn *, const Json *) = {
    on_post, on_zone, on_member, on_leave, on_delete, on_wipe, on_zone_delete, on_paid_signin, on_checkout, on_sync, on_get, on_watch,
    on_room_join, on_room_leave, on_signal, on_relay, on_mail_put, on_mail_get, on_mail_ack,
};

int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
    static int ready;
    if (!ready) { t_fresh_db(); ready = 1; }
    if (size < 1) return 0;
    Json *j = json_parse((const char *)data + 1, size - 1);
    if (j) {
        Buf b;
        buf_init(&b);
        buf_json(&b, j);                  // writing back out must always work
        Json *again = b.failed ? NULL : json_parse(b.p, b.len);
        if (!again) abort();              // what we write, we can read
        json_free(again);
        buf_free(&b);
        static Conn c;
        memset(&c, 0, sizeof c);
        c.ws.fd = -1;
        c.hello = 1;
        handlers[data[0] % (sizeof handlers / sizeof *handlers)](&c, j);
        p2p_conn_closed(&c);              // (leave any room it joined: c lives on the stack)
        while (c.out_head) { OutMsg *m = c.out_head; c.out_head = m->next; free(m); }
        json_free(j);
    }
    return 0;
}
