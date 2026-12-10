// config.h - the server's settings in one place. Keep the numbers in step with the app's
// src/app/config.ts (lifetimes, prices, limits): both sides check the same rules.
#pragma once

#define CFG_PORT 8787                 // Caddy sends /ws here (deploy/Caddyfile)
#define CFG_MAX_CONNS 600             // a $4 droplet handles this easily; more wait
#define CFG_DATA_DIR "data"           // database + server key (git-ignored)

// ---- same as src/app/config.ts -----------------------------------------------------------------
#define CFG_HOUR_MS (60LL * 60 * 1000)
#define CFG_LIFE_PIXEL_MS (14 * 24 * CFG_HOUR_MS)   // free red pixel: 14 days
#define CFG_LIFE_ICON_MS (4 * 24 * CFG_HOUR_MS)     // $3 icon: 4 days
#define CFG_LIFE_ZONE_MS (7 * 24 * CFG_HOUR_MS)     // $5 zone image: 7 days
#define CFG_PRICE_ICON 300                          // cents
#define CFG_PRICE_ZONE 500
#define CFG_COMMENT_FREE 50                         // letters (JavaScript counts)
#define CFG_COMMENT_PAID 70
#define CFG_WORK_BITS 18                            // anti-spam puzzle
#define CFG_POSTS_PER_MINUTE 10                     // per signing key
#define CFG_MAX_FUTURE_MS (5 * 60 * 1000LL)         // times more than 5 minutes ahead are refused
#define CFG_AVATAR_MAX 12000
#define CFG_BIO_MAX 80
#define CFG_ZONE_NAME_MAX 32
#define CFG_NAME_MAX 24
#define CFG_PAID_GRACE_MS (24 * CFG_HOUR_MS)        // paid account with no purchase: gone after 24 h
#define CFG_STAYS 9007199254740991LL                // "until you leave" (Number.MAX_SAFE_INTEGER)

// ---- server-only limits -----------------------------------------------------------------------
#define CFG_SIGNED_AT_WINDOW_MS (5 * 60 * 1000LL)   // signed requests (delete, leave...) must be this fresh
#define CFG_POST_MAX_BYTES (700 * 1024)             // one post with its picture
#define CFG_ZONE_AREAS_MAX 16                       // a zone ad may cover up to 16 map squares
#define CFG_MSGS_PER_SECOND 20.0                    // per connection
#define CFG_MSGS_BURST 80.0
#define CFG_EXPIRE_EVERY_MS 60000                   // look for run-out items once a minute
#define CFG_TEST_CHECKOUT 1                         // 1 = TEST payments (no money). Stripe comes in Phase 5.
