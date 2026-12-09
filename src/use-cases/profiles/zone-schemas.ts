import { z } from 'zod';
import { LatLngSchema, type LatLng } from '../../domain/geo/geo-schemas';
import { PROFILE_ZONES } from '../../config-new/constants';

// A profile zone: a busy place drawn by the admin. Signed with the admin's key,
// so nobody else can add, move or rename one.
export const ProfileZoneSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{32}$/),
  name: z.string().trim().min(1).max(PROFILE_ZONES.NAME_MAX),
  coordinates: z.array(LatLngSchema).min(3).max(200),
  createdAt: z.number().int().nonnegative(),
  admin: z.string().regex(/^[A-Za-z0-9_-]{43}$/), // the admin key that signed it
  sig: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

export type ProfileZone = z.infer<typeof ProfileZoneSchema>;
export type UnsignedZone = Omit<ProfileZone, 'sig'>;

const r6 = (n: number) => Number(n.toFixed(6));

/** The exact text the admin signs. Changing any field breaks the signature. */
export function zoneSignedText(z: UnsignedZone): string {
  const coords = z.coordinates.map((p) => [r6(p.lat), r6(p.lng)]);
  return JSON.stringify(['profile-zone/v1', z.id, z.name.trim(), coords, z.createdAt, z.admin]);
}

export const roundCoords = (c: LatLng[]): LatLng[] => c.map((p) => ({ lat: r6(p.lat), lng: r6(p.lng) }));
