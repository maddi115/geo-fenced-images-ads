import type { LatLng } from '../../domain/geo/geo-schemas';
import type { Author, Post } from '../posts/post-schemas';
import type { ProfileZone } from './zone-schemas';

// Who is "in" a profile zone: everyone who has a post inside it right now.
// (Live check-ins need the server, which comes in a later phase.)

export interface ZonePerson {
  key: string;
  name: string;
  avatar: string | null;
  posts: Post[]; // their posts inside this zone, newest first
  latest: number; // time of their newest post here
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

export function peopleInZone(zone: Pick<ProfileZone, 'coordinates'>, posts: readonly Post[]): ZonePerson[] {
  const byKey = new Map<string, ZonePerson>();
  for (const p of posts) {
    if (!insideRing(zone.coordinates, postSpot(p))) continue;
    const a: Author = p.author;
    let person = byKey.get(a.key);
    if (!person) {
      person = { key: a.key, name: a.name, avatar: a.avatar, posts: [], latest: 0 };
      byKey.set(a.key, person);
    }
    person.posts.push(p);
    if (p.createdAt >= person.latest) {
      // the newest post has their current name and picture
      person.latest = p.createdAt;
      person.name = a.name;
      person.avatar = a.avatar;
    }
  }
  const people = [...byKey.values()];
  for (const person of people) person.posts.sort((x, y) => y.createdAt - x.createdAt);
  return people.sort((x, y) => y.latest - x.latest);
}
