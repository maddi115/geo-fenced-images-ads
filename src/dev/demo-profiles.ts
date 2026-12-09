// DEV ONLY: sample profiles so you can see the profiles view full (2 pages).
// Only loaded from the admin panel in `npm run dev`; never part of a real build.
// Avatars: DiceBear "Avataaars" (cartoon faces, made right here in the browser, no downloads).

import { createAvatar } from '@dicebear/core';
import { avataaars } from '@dicebear/collection';
import { PROFILE, PROFILE_ZONES } from '../app/config';
import { toBase64Url, signText } from '../identity/keys';
import { setAvatarFile } from '../identity/profile';
import { fetchPicture } from '../identity/google';
import { memberSignedText } from '../profiles/members/member-types';
import { memberActions } from '../profiles/members/members-store';

/** your photo for the demo (downloaded by your browser) */
export const MY_DEMO_PHOTO = 'https://i.imgur.com/2D8gFpZ.png';

// placeholder people (made-up names)
const NAMES = [
  'Ana', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivy', 'Jo', 'Kai', 'Lu', 'Mo',
  'Nia', 'Oz', 'Pia', 'Quin', 'Rae', 'Sol', 'Tao', 'Uma', 'Vic', 'Wes', 'Xan', 'Yuki',
];
const TAGS = ['⭐', '🔥', '💎', '🚀', '🌙', '⚡', '🎮', '🎯', '🎨', '🎵', '🎸', '🍄', '🌵', '🌊', '🍀', '🦋'];
const BIOS = [
  'Section 12, come say hi', 'Here for the game', 'Selling vintage tees', 'Looking for a ride home',
  'First time here!', 'Photographer, ask for a pic', 'Tailgate crew', 'Volunteer, ask me anything',
  'Lost my friends lol', 'Food truck by gate 7', 'Season ticket since 2019', 'Just vibing',
];
const BACKGROUNDS = ['b6e3f4', 'c0aede', 'd1d4f9', 'ffd5dc', 'ffdfbf'];

/** cartoon face -> small webp picture, like a real profile photo */
async function avatarFor(seed: string): Promise<string> {
  const svg = createAvatar(avataaars, { seed, backgroundColor: BACKGROUNDS, size: PROFILE.AVATAR_PX }).toString();
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = PROFILE.AVATAR_PX;
  c.getContext('2d')!.drawImage(img, 0, 0, PROFILE.AVATAR_PX, PROFILE.AVATAR_PX);
  let url = c.toDataURL('image/webp', 0.85);
  if (url.length > PROFILE.AVATAR_MAX_CHARS) url = c.toDataURL('image/webp', 0.6);
  return url;
}

/** adds `count` signed sample profiles to a zone; returns how many were accepted */
export async function addDemoProfiles(zoneId: string, count = NAMES.length): Promise<number> {
  const now = Date.now();
  const stay = PROFILE_ZONES.JOIN_HOURS * 60 * 60 * 1000;
  const list: unknown[] = [];
  for (let i = 0; i < count; i++) {
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const key = toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey));
    const joinedAt = now - (i + 1) * 90_000; // a minute and a half apart, newest first
    const unsigned = {
      zoneId,
      key,
      name: `${NAMES[i % NAMES.length]}#${1000 + ((i * 7919) % 9000)}${TAGS[i % TAGS.length]}`,
      avatar: await avatarFor(`${zoneId}-${i}`),
      bio: BIOS[i % BIOS.length],
      paid: i % 6 === 2, // a few paid users, to see the gold look
      joinedAt,
      expiresAt: joinedAt + stay,
    };
    list.push({ ...unsigned, sig: await signText(memberSignedText(unsigned), { publicKey: key, privateKey: pair.privateKey }) });
  }
  return memberActions.receiveMembers(list);
}

/** downloads the demo photo and makes it your profile picture; returns an error or null */
export async function useMyDemoPhoto(url = MY_DEMO_PHOTO): Promise<string | null> {
  const blob = await fetchPicture(url);
  if (!blob) return "Couldn't download your photo. Use Edit profile and tap the circle to pick it.";
  return setAvatarFile(blob);
}

/** removes every sample profile (keeps yours) */
export function removeDemoProfiles(myKey: string) {
  memberActions.clearExcept(myKey);
}
