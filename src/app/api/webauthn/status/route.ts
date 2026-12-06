import { NextResponse } from 'next/server';
import { ensureWebAuthnTables, getSql } from '@/lib/webauthn-server';

export async function GET(req: Request) {
  try {
    await ensureWebAuthnTables();
    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const staffName = String(searchParams.get('staffName') || '')
      .trim()
      .toUpperCase();

    if (!staffName) {
      return NextResponse.json({ registered: false });
    }

    const rows = await sql`
      SELECT 1
      FROM uf_staff_passkeys
      WHERE UPPER(TRIM(staff_name)) = ${staffName}
      LIMIT 1
    `;

    return NextResponse.json({ registered: rows.length > 0 });
  } catch (err) {
    console.error('GET /api/webauthn/status error:', err);
    return NextResponse.json(
      { registered: false, error: 'Failed to check fingerprint status.' },
      { status: 500 }
    );
  }
}