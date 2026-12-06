import { NextResponse } from 'next/server';
import { generateRegistrationOptions } from '@simplewebauthn/server';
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

    if (!staffName || staffName === 'DESTINY') {
      return NextResponse.json(
        { error: 'Valid staff name is required' },
        { status: 400 }
      );
    }

    const existing = await sql`
      SELECT credential_id FROM uf_staff_passkeys
      WHERE UPPER(staff_name) = ${staffName}
    `;

    // Lock to 1 biometric credential per staff member (Admin can reset in DB if phone changes)
    if (existing.length > 0) {
      return NextResponse.json(
        {
          error: `${staffName} already has Face ID or a fingerprint registered. Ask Admin if you changed phones.`,
        },
        { status: 409 }
      );
    }

    const { rpName, rpID } = getRpConfig(req);
    const userID = new TextEncoder().encode(`uf-${staffName}`);

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID,
      userName: staffName,
      userDisplayName: staffName,
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform', // Triggers iPhone Face ID or built-in fingerprint
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    await sql`
      INSERT INTO uf_webauthn_challenges (staff_name, challenge, expires_at)
      VALUES (${staffName}, ${options.challenge}, NOW() + INTERVAL '5 minutes')
      ON CONFLICT (staff_name)
      DO UPDATE SET challenge = EXCLUDED.challenge, expires_at = EXCLUDED.expires_at
    `;

    return NextResponse.json(options);
  } catch (err) {
    console.error('register-options error:', err);
    return NextResponse.json(
      { error: 'Failed to start Face ID / fingerprint setup' },
      { status: 500 }
    );
  }
}