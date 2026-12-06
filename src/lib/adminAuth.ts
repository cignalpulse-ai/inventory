import crypto from 'crypto';
import { cookies } from 'next/headers';
import { sql } from '@/lib/neon';

export const ADMIN_COOKIE_NAME = 'uf_admin_session';

function getSecret(): string {
  return process.env.ADMIN_SESSION_SECRET || 'dev-only-change-me-in-production';
}

export function createSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      email,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
    })
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifySessionToken(token?: string): { email: string } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.email || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return { email: parsed.email };
  } catch {
    return null;
  }
}

export async function getCurrentAdmin(): Promise<{ email: string } | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return verifySessionToken(raw);
}

export async function verifyAdminCredentials(
  email: string,
  password: string
): Promise<{ email: string } | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await sql`
    select email
    from public.admin_users
    where lower(email) = ${normalizedEmail}
      and password_hash = crypt(${password}, password_hash)
    limit 1
  `;

  if (rows.length === 0) return null;
  return { email: rows[0].email as string };
}