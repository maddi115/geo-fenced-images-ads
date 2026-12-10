// Video clips on a profile:
//   preview  - up to 5 s, plays when someone looks at the profile, stays 14 days
//   check-in - 3 s "I'm here today", stays 31 hours, marked for everyone who looks
import { CLIPS } from '../../app/config';

export type ClipKind = 'preview' | 'checkin';

export interface Clip {
  id: string;        // `${kind}:${owner key}`
  owner: string;     // the profile's signing key
  kind: ClipKind;
  blob: Blob;        // the video itself
  createdAt: number;
  expiresAt: number;
}

const HOUR = 60 * 60 * 1000;
export const CLIP_RULES: Record<ClipKind, { seconds: number; lifeMs: number; life: string }> = {
  preview: { seconds: CLIPS.PREVIEW_SECONDS, lifeMs: CLIPS.PREVIEW_DAYS * 24 * HOUR, life: `${CLIPS.PREVIEW_DAYS} days` },
  checkin: { seconds: CLIPS.CHECKIN_SECONDS, lifeMs: CLIPS.CHECKIN_HOURS * HOUR, life: `${CLIPS.CHECKIN_HOURS} hours` },
};

/** "2h ago" */
export function agoText(ms: number) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

/** "4 days left" / "3h left" */
export function leftText(ms: number) {
  const h = Math.floor(ms / HOUR);
  if (h >= 48) return `${Math.ceil(ms / (24 * HOUR))} days left`;
  if (h >= 1) return `${h}h left`;
  return `${Math.max(1, Math.floor(ms / 60000))}m left`;
}
