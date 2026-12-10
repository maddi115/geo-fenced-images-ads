import type { LatLng } from '../map/geo-types';
import type { Post } from '../posts/post-types';
import type { ProfileZone } from './zones/zone-types';
import type { Member } from './members/member-types';

// Who is in a profile zone:
//   1. people who added their profile with "Join zone" (you first)
//   2. people who have a post inside the zone
// Someone who did both shows up once, with their joined profile.

export interface ZonePerson {
  key: string;
  name: string;
  avatar: string | null;
  bio: string;
  joined: boolean; // added their profile to this zone
  paid: boolean;   // has a paid account (white look)
  posts: Post[];   // their posts inside this zone, newest first
  latest: number;  // when they joined, or their newest post here
}

/** ray casting; fine for city-sized areas in plain lat/lng */
export function insideRing(ring: LatLng[], p: LatLng): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
      inside = !inside;
    }
  }
  return inside;
}

/** where a post sits: its point, or the middle of its zone */
export function postSpot(p: Post): LatLng {
  if (p.kind !== 'zone') return p.at;
  const lats = p.coordinates.map((c) => c.lat), lngs = p.coordinates.map((c) => c.lng);
  return { lat: (Math.max(...lats) + Math.min(...lats)) / 2, lng: (Math.max(...lngs) + Math.min(...lngs)) / 2 };
}

export function peopleInZone(
  zone: Pick<ProfileZone, 'id' | 'coordinates'>,
  posts: readonly Post[],
  members: readonly Member[] = [],
  myKey = '',
  now = Date.now(),
): ZonePerson[] {
  const byKey = new Map<string, ZonePerson>();

  for (const m of members) {
    if (m.zoneId !== zone.id || m.expiresAt <= now) continue;
    byKey.set(m.key, { key: m.key, name: m.name, avatar: m.avatar, bio: m.bio, joined: true, paid: m.paid, posts: [], latest: m.joinedAt });
  }

  for (const p of posts) {
    if (!insideRing(zone.coordinates, postSpot(p))) continue;
    const a = p.author;
    let person = byKey.get(a.key);
    if (!person) {
      person = { key: a.key, name: a.name, avatar: a.avatar, bio: '', joined: false, paid: false, posts: [], latest: 0 };
      byKey.set(a.key, person);
    }
    person.posts.push(p);
    if (!person.joined && p.createdAt >= person.latest) {
      // the newest post has their current name and picture
      person.latest = p.createdAt;
      person.name = a.name;
      person.avatar = a.avatar;
    }
  }

  const people = [...byKey.values()];
  for (const person of people) person.posts.sort((x, y) => y.createdAt - x.createdAt);
  // you first, then joined profiles, then posters; newest first within each
  const rank = (p: ZonePerson) => (p.key === myKey ? 0 : p.joined ? 1 : 2);
  return people.sort((x, y) => rank(x) - rank(y) || y.latest - x.latest);
}
