import crypto from 'node:crypto';

export interface SessionPayload {
  userId: string;
  email: string;
  displayName: string;
  isSuperAdmin: boolean;
  exp: number; // epoch ms
}

export const SESSION_COOKIE_NAME = 'cammino_session';
export const SUPER_ADMIN_COOKIE_NAME = 'cammino_superadmin';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Run dummy compare to keep constant-ish timing
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(payload: SessionPayload, secret: string): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  if (!timingSafeStringMatch(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface GoogleTokenInfo {
  email: string;
  name: string;
  emailVerified: boolean;
}

/**
 * Verifica il Google ID Token restituito da "Sign in with Google"
 * tramite l'endpoint ufficiale Google OAuth2 tokeninfo (zero dipendenze pesanti).
 */
export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string
): Promise<GoogleTokenInfo | null> {
  if (!idToken || !expectedClientId) return null;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (data.aud !== expectedClientId) return null;
    if (data.email_verified !== 'true' && data.email_verified !== true) return null;
    const email = String(data.email || '').trim().toLowerCase();
    if (!email) return null;
    const name = String(data.name || email.split('@')[0] || 'Responsabile').trim();
    return { email, name, emailVerified: true };
  } catch {
    return null;
  }
}
