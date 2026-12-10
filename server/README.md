# server/ — the geofence C server

One small program (`./geofence`) on the $4 droplet. It keeps the **final copy** of every post,
profile zone and joined profile, sends changes live to the phones that are looking, helps
phones catch up after sleep, and is the **only** place that can make something paid.

- One thread, one epoll loop, one SQLite file (`data/geofence.db`). Locked down with
  Landlock + seccomp after start-up (freak-kit's sandbox).
- About 680 KB, a few MB of memory. Caddy in front does HTTPS.

## Run it

```bash
sudo apt install build-essential libsqlite3-dev zlib1g-dev   # once
npm run dev                  # from the repo root: builds + starts this server and the site
```

Or by itself: `make && ./geofence --dev` (in this folder). `--dev` = every key may act as admin.

## Test it

```bash
make test                    # C tests (incl. numbers + text that must match JavaScript exactly)
make && node tests/e2e.mjs   # the real server, talked to like the app does (39 checks)
# (make test includes test_p2p: rooms, introductions, seeders, relay, mailbox)
make check                   # the C tests with AddressSanitizer + UBSan
make fuzz                    # 60 s of random messages (needs clang + libclang-rt-18-dev)
```

## The folders

```
server/
├── Makefile
├── engine/        freak-kit parts, copied as-is (ws.c, hash.h, pack.h, sandbox.c) — FREAK_KIT_VERSION
├── vendor/        Monocypher: Ed25519 signatures
├── app/
│   ├── main.c       the loop: connections, hello, message → feature, run-out items once a minute
│   ├── server.h     what features share: a connection, replies, the clock
│   ├── config.h     settings (lifetimes, prices, limits) — keep in step with src/app/config.ts
│   ├── protocol.def every message, both ways → gen/protocol.h + ../src/sync/gen/protocol.ts
│   ├── gen/         made by tools/gen-protocol.mjs (don't edit)
│   ├── json/        JSON in, and JSON + numbers out exactly like the browser's JSON.stringify
│   ├── db/          schema.sql + db.c (only place with SQL)
│   ├── checks/      sha256, signatures, the anti-spam puzzle, rate limits, JavaScript text rules
│   ├── posts/       free pixels + paid ads: the same checks as the app's checkPost()
│   ├── zones/       profile zones (admin-signed)
│   ├── members/     joined profiles (one zone at a time, no replaying old joins)
│   ├── admin/       admin keys, delete any post, reset all, delete a zone
│   ├── paid/        ★ EVERYTHING PAID — read paid/README.md
│   ├── sync/        map squares, catch-up (negentropy), squeezed replies, live push
│   └── p2p/         the server's part of P2P: intro.c (rooms, introductions), seed.c, fallback.c,
│                    mailbox.c (offline mail), proof.c (signed set proofs)
├── tests/         test_checks.c, test_paid.c, test_sync.c, e2e.mjs, fuzz/, vectors/
├── tools/         gen-protocol.mjs
└── deploy/        Caddyfile, geofence.service
```

## What the server does vs. what P2P does

| Server (this folder) | P2P (phones, `src/p2p/`) |
|---|---|
| final copy of everything | finding peers (public Nostr relays) |
| ALL paid stuff: accounts, checkout, stamps | rooms = zone pages, gossip, presence |
| catch-up after sleep, signed set proofs | loading posts/zones from peers |
| mailbox for offline people, last-resort relay | chat + pokes direct first |
| admin, picks 2 seeders per room, introductions | seeding, sharing copies |

## Signed texts (must match the app byte for byte)

| What | Signed by | Text |
|---|---|---|
| post | author | `gfmap-post-1\n<kind>\n<where>\n<comment>\n<image sha256>\n<created>\n<expires>\n<name>\n<avatar sha256>\n<key>` |
| zone | admin | `JSON.stringify(['profile-zone/v1', id, name, coords, createdAt, admin])` |
| profile | person | `JSON.stringify(['zone-member/v2', zoneId, key, name, avatar, bio, paid, joinedAt, expiresAt])` |
| delete | author/admin | `gfmap-delete-1\n<id>\n<at>\n<key>` |
| reset all | admin | `gfmap-wipe-1\n<at>\n<key>` |
| delete zone | admin | `gfmap-zone-delete-1\n<id>\n<at>\n<key>` |
| leave | person | `gfmap-leave-1\n<zone id>\n<at>\n<key>` |
| I'm here (room) | person | `gfmap-peer-1\n<room>\n<peer id>\n<nostr key>\n<at>\n<key>` |
| chat / poke | sender | `gfmap-mail-1\n<id>\n<from>\n<to>\n<at>\n<sha256 of the sealed box>` |
| get my mail | person | `gfmap-mail-get-1\n<at>\n<key>` |
| mail received | person | `gfmap-mail-ack-1\n<ids, commas>\n<at>\n<key>` |
| set proof | **server** | `gfmap-proof-1\n<set>\n<count>\n<fingerprint>\n<at>` |
| paid texts | see `app/paid/README.md` | |

`at` must be within 5 minutes of the server's clock.

## Deploy on the $4 droplet (Ubuntu)

1. `sudo apt install build-essential libsqlite3-dev zlib1g-dev caddy`
2. `sudo useradd -r geofence`, copy the repo to `/srv/geofence`, then in `/srv/geofence/server`:
   `make && sudo mkdir -p data && sudo chown geofence data`
3. Admin: put your key (Admin menu → copy key) in `data/admin-keys`, one per line.
4. `sudo cp deploy/geofence.service /etc/systemd/system/ && sudo systemctl enable --now geofence`
5. Site: `npm run build`, copy `dist/` to `/srv/geofence/site`, put `deploy/Caddyfile` in `/etc/caddy/`
   (change the domain), `sudo systemctl reload caddy`.
6. Paste the server key it prints (`journalctl -u geofence`) into `SERVER.KEY` in `src/app/config.ts`
   and build again, so phones only trust paid stamps from your server.
7. Back up `data/` (the database and `server-key`). Never commit it.
