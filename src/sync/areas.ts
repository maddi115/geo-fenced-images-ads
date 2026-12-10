// Map squares (zoom 12, about 8 km across in LA): posts are synced square by square, only
// the ones on screen (nearest the middle first). Same math as server/app/sync/areas.c.
import type { LatLng } from '../map/geo-types';
import { SERVER } from '../app/config';
import { AREA_ZOOM } from './gen/protocol';

const TILES = 2 ** AREA_ZOOM;
const merc = (p: LatLng) => {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  return { x: (p.lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};
const tile = (m: number) => Math.max(0, Math.min(TILES - 1, Math.floor(m * TILES)));

export const areaOf = (p: LatLng) => { const m = merc(p); return `a:${tile(m.x)},${tile(m.y)}`; };

/** the squares between two corners of the screen, nearest the middle first */
export function areasOnScreen(a: LatLng, b: LatLng, max: number = SERVER.MAX_MAP_AREAS): string[] {
  const ma = merc(a), mb = merc(b);
  const x0 = tile(Math.min(ma.x, mb.x)), x1 = tile(Math.max(ma.x, mb.x));
  const y0 = tile(Math.min(ma.y, mb.y)), y1 = tile(Math.max(ma.y, mb.y));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const out: { s: string; d: number }[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ s: `a:${x},${y}`, d: (x - cx) ** 2 + (y - cy) ** 2 });
  return out.sort((p, q) => p.d - q.d).slice(0, max).map((o) => o.s).sort();
}
