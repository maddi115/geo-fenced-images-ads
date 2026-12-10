// protocol.ts - made by tools/gen-protocol.mjs from server/app/protocol.def: do not edit

export const PROTO_VERSION = 1;
export const PART_BYTES = 3000; // app -> server: bigger messages go in pieces (the engine reads 4 KB at a time)
export const SERVER_PART_BYTES = 60000; // server -> app: pieces of big messages (fits the 256 KB send queue)
export const MAX_MESSAGE = 1048576; // biggest whole message, after joining the pieces
export const BUCKETS = 16; // sync: every set is split in 16 buckets by its ids
export const MAX_WATCH = 64; // sets one connection can watch at once (map squares + zones + zone profiles)
export const MAX_GET = 200; // ids per "get"
export const AREA_ZOOM = 12; // the map squares that posts are grouped by (about 8 km across in LA)

/** messages the app sends */
export type SendType = 'hello' | 'watch' | 'sync' | 'get' | 'post' | 'zone' | 'member' | 'delete' | 'wipe' | 'zone_delete' | 'leave' | 'paid_signin' | 'checkout' | 'part';
/** messages the server sends */
export type RecvType = 'hi' | 'same' | 'diff' | 'items' | 'put' | 'del' | 'ok' | 'no' | 'part';
