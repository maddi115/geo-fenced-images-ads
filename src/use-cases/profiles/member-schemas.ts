import { z } from 'zod';
import { PROFILE } from '../../config-new/constants';

// A profile someone added to a zone ("Join zone"). Signed with their own key,
// so nobody can put a fake profile in your name.
export const MemberSchema = z.object({
  zoneId: z.string().regex(/^[0-9a-f]{32}$/),
  key: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  name: z.string().min(1).max(24),
  avatar: z.string().startsWith('data:image/').max(PROFILE.AVATAR_MAX_CHARS).nullable(),
  bio: z.string().max(PROFILE.BIO_MAX),
  joinedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
  sig: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
});

export type Member = z.infer<typeof MemberSchema>;
export type UnsignedMember = Omit<Member, 'sig'>;

/** The exact text a person signs when joining. Changing any field breaks the signature. */
export function memberSignedText(m: UnsignedMember): string {
  return JSON.stringify(['zone-member/v1', m.zoneId, m.key, m.name, m.avatar, m.bio, m.joinedAt, m.expiresAt]);
}
