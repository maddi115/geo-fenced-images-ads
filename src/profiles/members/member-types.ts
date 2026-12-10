import { z } from 'zod';
import { PROFILE } from '../../app/config';

// A profile someone added to a zone ("Join zone"). Signed with their own key,
// so nobody can put a fake profile in your name.
export const MemberSchema = z.object({
  zoneId: z.string().regex(/^[0-9a-f]{32}$/),
  key: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  name: z.string().min(1).max(24),
  avatar: z.string().startsWith('data:image/').max(PROFILE.AVATAR_MAX_CHARS).nullable(),
  bio: z.string().max(PROFILE.BIO_MAX),
  // has a paid account (white look). A TEST flag for now: the server will confirm real payments.
  paid: z.boolean(),
  joinedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
  sig: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

export type Member = z.infer<typeof MemberSchema>;

/** expiresAt for a joined profile that stays until its owner leaves */
export const STAYS = Number.MAX_SAFE_INTEGER;
export type UnsignedMember = Omit<Member, 'sig'>;

/** The exact text a person signs when joining. Changing any field breaks the signature. */
export function memberSignedText(m: UnsignedMember): string {
  return JSON.stringify(['zone-member/v2', m.zoneId, m.key, m.name, m.avatar, m.bio, m.paid, m.joinedAt, m.expiresAt]);
}
