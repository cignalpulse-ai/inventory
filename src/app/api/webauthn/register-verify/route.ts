import { NextResponse } from 'next/server';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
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
    const response = body.response;

    if (!staffName || !response) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    const challengeRows = await sql`
      SELECT challenge FROM uf_webauthn_challenges
      WHERE staff_name = ${staffName} AND expires_at > NOW()
      LIMIT 1
    `;

    if (challengeRows.length === 0) {
      return NextResponse.json(
        { error: 'Registration expired. Tap Enable Face ID / Touch again.' },
        { status: 400 }
      );
    }

    const { rpID, origin } = getRpConfig(req);
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeRows[0].challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json(
        { error: 'Face ID / fingerprint verification failed.' },
        { status: 400 }
      );
    }

    const { credential } = verification.registrationInfo;
    const publicKeyBase64 = Buffer.from(credential.publicKey).toString('base64');

    await sql`
      INSERT INTO uf_staff_passkeys (credential_id, staff_name, public_key, counter, transports)
      VALUES (
        ${credential.id},
        ${staffName},
        ${publicKeyBase64},
        ${credential.counter},
        ${JSON.stringify(response.response?.transports || ['internal'])}::jsonb
      )
    `;

    await sql`DELETE FROM uf_webauthn_challenges WHERE staff_name = ${staffName}`;

    return NextResponse.json({ ok: true, staffName });
  } catch (err) {
    console.error('register-verify error:', err);
    return NextResponse.json(
      { error: 'Could not save Face ID / fingerprint credential' },
      { status: 500 }
    );
  }
}