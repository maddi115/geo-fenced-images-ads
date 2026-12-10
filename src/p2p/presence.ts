// Who's on a zone page right now: everyone who said "I'm here" in that room (through the
// relays, our server, or a direct link) in the last minute or so, plus you.
import { roomsVersion, peersIn } from './rooms';

/** account keys on this zone page right now (screens: this updates by itself) */
export function hereNow(zoneId: string, myKey?: string): string[] {
  roomsVersion();
  const keys = new Set(peersIn(`zone:${zoneId}`).map((p) => p.key));
  if (myKey) keys.add(myKey);
  return [...keys];
}
export const isHere = (zoneId: string, key: string) => hereNow(zoneId).includes(key);
