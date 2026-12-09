import { GOOGLE_CLIENT_ID } from '../app/config';

// "Sign in with Google" for the PAID account (Google Identity Services, free). Used by
// paid-user/PaidLogin.tsx when GOOGLE_CLIENT_ID is set; otherwise the paid login pretends.
// For now it only fills in your name and photo. Nothing from Google is saved:
// not your email, not the sign-in ticket. When the C server exists, it will check the
// ticket properly and link the Google account to your signing key.

export const googleEnabled = GOOGLE_CLIENT_ID.trim().length > 0;

export interface GoogleProfile {
  name: string;       // full name, e.g. "Sam Rivera"
  givenName: string;  // first name
  picture: string | null; // https URL of the profile photo
}

interface GoogleIdApi {
  initialize(opts: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string; auto_select?: boolean }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}
type WithGoogle = typeof window & { google?: { accounts?: { id?: GoogleIdApi } } };

let scriptLoad: Promise<GoogleIdApi> | null = null;

function loadGoogle(): Promise<GoogleIdApi> {
  if (!scriptLoad) {
    scriptLoad = new Promise((resolve, reject) => {
      const ready = () => {
        const api = (window as WithGoogle).google?.accounts?.id;
        if (api) resolve(api);
        else reject(new Error('Google sign-in did not load'));
      };
      if ((window as WithGoogle).google?.accounts?.id) return ready();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = ready;
      s.onerror = () => { scriptLoad = null; reject(new Error('Could not reach Google')); };
      document.head.appendChild(s);
    });
  }
  return scriptLoad;
}

/** reads the name + photo out of Google's ticket (a JWT); the signature is checked by the server later */
function readTicket(jwt: string): GoogleProfile {
  const part = jwt.split('.')[1] ?? '';
  const b64 = part.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (part.length % 4)) % 4);
  const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  const data = JSON.parse(json) as { name?: string; given_name?: string; picture?: string };
  return { name: data.name ?? '', givenName: data.given_name ?? data.name ?? '', picture: data.picture ?? null };
}

/** draws Google's own button into `el` */
export async function renderGoogleButton(el: HTMLElement, onProfile: (p: GoogleProfile) => void): Promise<void> {
  const api = await loadGoogle();
  api.initialize({
    client_id: GOOGLE_CLIENT_ID,
    ux_mode: 'popup',
    auto_select: false,
    callback: (r) => {
      try {
        onProfile(readTicket(r.credential));
      } catch (e) {
        console.error('Could not read the Google sign-in', e);
      }
    },
  });
  api.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signup_with', width: 260 });
}

/** downloads the Google photo so it can become your small profile picture */
export async function fetchPicture(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith('image/') ? blob : null;
  } catch {
    return null;
  }
}
