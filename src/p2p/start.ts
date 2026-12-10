// Starts P2P (called once by main.tsx). The pieces wire themselves up when loaded.
import { P2P } from '../app/config';
import { startRelays } from './relays';
import './rooms';
import './peers';
import './gossip';
import './snapshot';
import './messages';

export function startP2P() {
  if (!P2P.ENABLED || typeof RTCPeerConnection === 'undefined') return;
  startRelays();
}
