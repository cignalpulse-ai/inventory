import { NextResponse } from 'next/server';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import {
  ensureWebAuthnTables,
  getRpConfig,
  getSql,
} from '@/lib/webauthn-server';

export async function POST(req: Request) {
  try {
    await ensureWebAuthnTables();
    const sql = getSql();
    const body = await req.json();
    const staffName = String(body.staffName || '').trim().toUpperCase();

    const creds = await sql`
      SELECT credential_id, transports FROM uf_staff_passkeys
      WHERE UPPER(staff_name) = ${staffName}
    `;

    if (creds.length === 0) {
      return NextResponse.json(
        {
          needsRegistration: true,
          error: `No Face ID or fingerprint registered for ${staffName} yet. Tap "Enable Face ID / Touch" first.`,
        },
        { status: 404 }
      );
    }

    const { rpID } = getRpConfig(req);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: creds.map((c) => ({
        id: c.credential_id,
        transports: c.transports || ['internal'],
      })),
    });

    await sql`
      INSERT INTO uf_webauthn_challenges (staff_name, challenge, expires_at)
      VALUES (${staffName}, ${options.challenge}, NOW() + INTERVAL '5 minutes')
      ON CONFLICT (staff_name)
      DO UPDATE SET challenge = EXCLUDED.challenge, expires_at = EXCLUDED.expires_at
    `;

    return NextResponse.json(options);
  } catch (err) {
    console.error('auth-options error:', err);
    return NextResponse.json(
      { error: 'Failed to initialize Face ID / fingerprint check' },
      { status: 500 }
    );
  }
}