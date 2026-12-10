// ALL settings in one place: sizes, zoom levels, prices, lifetimes, limits,
// profile zone admin keys and the Google Client ID.

export const ZOOM = {
  AD_INFO_THRESHOLD: 16,
} as const;

export const MARKER = {
  SIZE: 80,
  HALF_SIZE: 40,
} as const;

export const BUBBLE = {
  WIDTH: 280,
  HEIGHT: 160,
  ARROW_HEIGHT: 8,
  GAP_ABOVE_MARKER: 16,
} as const;

// Comment length: free red pixels get 50 letters, paid posts 70
export const COMMENT = {
  CHAR_LIMIT: 70,
  FREE_CHAR_LIMIT: 50,
} as const;
export const COMMENT_LIMIT = { pixel: COMMENT.FREE_CHAR_LIMIT, icon: COMMENT.CHAR_LIMIT, zone: COMMENT.CHAR_LIMIT } as const;

export const MAP_CONFIG = {
  initialZoom: 13,
  initialCenter: [34.0522, -118.2437] as [number, number],
  minZoom: 10,
  maxZoom: 19,
} as const;

// Free post: a red pixel with a comment
export const PIXEL = {
  SIZE: 10,
  COLOR: '#ef4444',
} as const;

// Paid icon: fixed 225px. No growing over time.
// SCALE_WITH_ZOOM: true = 225px at zoom 16, smaller when zoomed out (keeps the city view clean)
//                  false = always exactly 225px on screen
export const ICON = {
  SIZE: 225,
  REF_ZOOM: 16,
  MIN_SIZE: 24,
  SCALE_WITH_ZOOM: true,
  MAX_UPLOAD_PX: 450, // uploads are shrunk to this before saving
} as const;

export const ZONE = {
  MAX_UPLOAD_PX: 1024,
  FILL_COLOR: '#0066ff',
  FILL_OPACITY: 0.09,
  BORDER_COLOR: '#0066ff',
  BORDER_WIDTH: 2,
} as const;

// Prices in cents. Change these to change what users pay.
export const PRICES = {
  icon: 300, // $3.00
  zone: 500, // $5.00
} as const;

// How long each post stays on the map. This is locked inside the post's signature,
// so nobody can make a post last longer.
// A paid ad (icon or zone image) placed on top of older free red pixels deletes them
// (posts/takeover.ts).
const HOUR = 60 * 60 * 1000;
export const LIFETIME_MS = {
  pixel: 14 * 24 * HOUR, // free red pixel: 14 days
  icon: 4 * 24 * HOUR, // $3 icon: 4 days
  zone: 7 * 24 * HOUR, // $5 zone image: 7 days
} as const;

export const LIFETIME_LABEL = { pixel: '14 days', icon: '4 days', zone: '7 days' } as const;

// Spam protection
export const TRUST = {
  WORK_BITS: 18, // anti-spam puzzle: about 1 second on a PC, a few seconds on a phone
  MAX_POSTS_PER_MINUTE: 10, // per person (per signing key)
  MAX_FUTURE_MS: 5 * 60 * 1000, // posts dated more than 5 minutes ahead are dropped
} as const;

// Username + profile picture
export const PROFILE = {
  NAME_MAX_LETTERS: 5,
  AVATAR_PX: 96, // sharp in the profiles grid's big circles, still small enough to travel in posts
  AVATAR_MAX_CHARS: 12000, // the picture travels inside every post, so it stays tiny
  BIO_MAX: 80,
} as const;

// Profile zones: busy places (a stadium, a campus) where tapping shows who is there.
// Only the admin can add them. Each zone is signed with the admin's key, and the app
// ignores any zone not signed by a key in this list.
// To become admin: open the site with ?admin at the end of the address, copy your key
// from the panel, and paste it here (keep the quotes).
export const PROFILE_ZONES = {
  ADMIN_KEYS: [] as string[],
  FILE: 'profile-zones.json', // in public/; the server will replace this file later
  NAME_MAX: 32,
  PER_PAGE: 13,      // profiles per page in the profiles view
  // Pulse, Reveal: hidden until payments + the server make them work. true = show them greyed out with a "soon" tag.
  SHOW_COMING_SOON: false,
  // a joined profile stays until you leave (free profiles are forever; paid accounts
  // still follow the 24-hour rule in PAID)
} as const;

// The server (server/ in this repo): keeps the final copy of everything and makes paid
// things paid. URL '' = same site, path /ws (Caddy in production, Vite's proxy in `npm run dev`).
// KEY: paste the server's public key here once it's deployed (printed when it starts), so
// phones only trust paid stamps from YOUR server. '' = trust the key the server sends (dev).
export const SERVER = {
  URL: '',
  KEY: '',
  RECONNECT_MAX_MS: 30_000,
  REQUEST_TIMEOUT_MS: 20_000,
  MAX_MAP_AREAS: 24, // map squares synced at once (the ones nearest the middle of the screen)
} as const;

// P2P (Phase 4b): phones share with each other first, the server is the backup.
// RELAYS: free public Nostr relays, only used to find each other (the messages are sealed).
// In `npm run dev` a small local relay is used instead (scripts/dev-relay.mjs, via Vite's /nostr).
export const P2P = {
  ENABLED: true,
  RELAYS: import.meta.env.DEV ? ['/nostr'] : ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net'],
  STUN: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'], // free; no paid TURN
  PAGE_SIZE: 13,          // a room is a zone page: up to 13 people linked in a ring
  MAX_LINKS: 4,           // direct links per phone (ring both ways + 2 shortcuts)
  ANNOUNCE_MS: 25_000,    // "I'm here" this often
  GONE_AFTER_MS: 70_000,  // not heard from in this long = gone
  MAX_HOPS: 4,            // how far a new post spreads phone to phone
  SNAPSHOT_WAIT_MS: 1_500, // ask people for a set this long before asking the server
} as const;

// "Sign up with Google": paste your OAuth Client ID here (Google Cloud Console ->
// APIs & Services -> Credentials -> OAuth client ID -> Web application). Free.
// Empty = the Google button is hidden and people sign up with a name + photo.
export const GOOGLE_CLIENT_ID = '';

// Video clips on profiles (kept on this device until the server exists):
//   preview: up to 5 seconds, plays when someone looks at your profile, stays 14 days
//   check-in: a 3-second "I'm here today" clip, stays 31 hours, marked for everyone
export const CLIPS = {
  PREVIEW_SECONDS: 5,
  PREVIEW_DAYS: 14,
  CHECKIN_SECONDS: 3,
  CHECKIN_HOURS: 31,
  MAX_MB: 12,
} as const;

// Tips: paid users can tip anyone. Free users get paid by signing in with Google;
// receiving is free. PLACEHOLDER until payments (Stripe) and the server.
export const TIPS = {
  AMOUNTS: [100, 500, 1000], // cents: $1, $5, $10
} as const;

// Paid accounts: a separate login (Google) for people who buy things. PLACEHOLDER for now:
// "Sign in with Google" pretends and makes a TEST account on this device.
// If a paid account buys nothing within DELETE_AFTER_HOURS, it is deleted.
export const PAID = {
  DELETE_AFTER_HOURS: 24,
  COLOR: '#ffffff', // white: the accent that marks paid users everywhere (ring, badge, edge, button)
} as const;
