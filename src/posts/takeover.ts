// Ads take over free posts: a paid ad (custom icon or zone image) placed on top of older
// free red pixels deletes them. Everyone works this out the same way from the posts
// themselves, so every map agrees on what's left.
import type { LatLng } from '../map/geo-types';
import type { Post, PixelPost } from './post-types';
import { ICON } from '../app/config';

// web-mercator x/y in 0..1 (same as the map engine)
const merc = (p: LatLng) => {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  return { x: (p.lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};

// half the icon's width at street level (ICON.SIZE px at ICON.REF_ZOOM), in mercator units
const ICON_HALF = ICON.SIZE / 2 / (256 * 2 ** ICON.REF_ZOOM);

function inside(pt: LatLng, poly: LatLng[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.lat > pt.lat !== b.lat > pt.lat && pt.lng < ((b.lng - a.lng) * (pt.lat - a.lat)) / (b.lat - a.lat) + a.lng) hit = !hit;
  }
  return hit;
}

/** does this ad cover this spot? */
export function adCovers(ad: { kind: Post['kind']; at?: LatLng | null; coordinates?: LatLng[] | null }, spot: LatLng) {
  if (ad.kind === 'zone' && ad.coordinates) return inside(spot, ad.coordinates);
  if (ad.kind === 'icon' && ad.at) {
    const a = merc(ad.at), b = merc(spot);
    return Math.abs(a.x - b.x) <= ICON_HALF && Math.abs(a.y - b.y) <= ICON_HALF;
  }
  return false;
}

/** free pixels an ad (or the ad being made) would delete */
export function pixelsUnder(ad: Parameters<typeof adCovers>[0], list: readonly Post[], before = Infinity): PixelPost[] {
  return list.filter((p): p is PixelPost => p.kind === 'pixel' && p.createdAt < before && adCovers(ad, p.at));
}

/** the list without the free pixels that a later ad was placed on top of */
export function dropTakenOver(list: readonly Post[]): Post[] {
  const ads = list.filter((p) => p.kind !== 'pixel');
  if (!ads.length) return [...list];
  return list.filter((p) => p.kind !== 'pixel' || !ads.some((ad) => ad.createdAt > p.createdAt && adCovers(ad, p.at)));
}
