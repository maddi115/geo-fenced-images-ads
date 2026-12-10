// Seeding: helping newcomers by sending them your copy of a room's posts and profiles, so the
// server doesn't have to. Our server picks about 2 phones per room (server/app/p2p/seed.c);
// any phone helps a little. Kept light: never on "Save data" or a low battery, and at most a
// few copies every 10 seconds.
const seeding = new Set<string>();
let light = false;
let served: number[] = [];

export function setSeeding(room: string, on: boolean) { if (on) seeding.add(room); else seeding.delete(room); }
export const isSeeder = (room: string) => seeding.has(room);
export const seederRooms = () => [...seeding];

/** may this phone send a copy now? (seeders: 6 per 10 s, everyone else: 2) */
export function maySendCopy(): boolean {
  if (light) return false;
  const now = Date.now();
  served = served.filter((t) => now - t < 10_000);
  if (served.length >= (seeding.size ? 6 : 2)) return false;
  served.push(now);
  return true;
}

if (typeof navigator !== 'undefined') {
  const conn = (navigator as any).connection;
  if (conn?.saveData) light = true;
  (navigator as any).getBattery?.().then((b: any) => {
    const check = () => { light = !!conn?.saveData || (!b.charging && b.level < 0.2); };
    check();
    b.addEventListener?.('levelchange', check);
    b.addEventListener?.('chargingchange', check);
  }).catch(() => {});
}
