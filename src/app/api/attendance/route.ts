import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import {
  ensureWebAuthnTables,
  getRpConfig,
  getSql,
  sendAdminAlertEmail,
} from '@/lib/webauthn-server';

async function isAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  return Boolean(cookieStore.get('uf_admin_session')?.value);
}

async function ensureAttendanceTable() {
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS uf_attendance_logs (
      id TEXT PRIMARY KEY,
      log_date TEXT NOT NULL,
      day_name TEXT NOT NULL,
      staff_name TEXT NOT NULL,
      role TEXT NOT NULL,
      shift TEXT NOT NULL,
      status TEXT NOT NULL,
      clock_in_time TEXT NOT NULL,
      clock_out_time TEXT NOT NULL DEFAULT '--',
      minutes_late INTEGER NOT NULL DEFAULT 0,
      penalty_ghs INTEGER NOT NULL DEFAULT 0,
      monthly_late_count INTEGER NOT NULL DEFAULT 0,
      monthly_flagged BOOLEAN NOT NULL DEFAULT FALSE,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE uf_attendance_logs ADD COLUMN IF NOT EXISTS penalty_ghs INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE uf_attendance_logs ADD COLUMN IF NOT EXISTS monthly_late_count INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE uf_attendance_logs ADD COLUMN IF NOT EXISTS monthly_flagged BOOLEAN NOT NULL DEFAULT FALSE`;
}

export async function GET(req: Request) {
  try {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ entries: [] });
    }

    await ensureAttendanceTable();
    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date');
    const month = searchParams.get('month');

    let rows;
    if (month) {
      const pattern = `${month}-%`;
      rows = await sql`
        SELECT * FROM uf_attendance_logs
        WHERE log_date LIKE ${pattern}
        ORDER BY log_date DESC, created_at DESC
      `;
    } else if (date) {
      rows = await sql`
        SELECT * FROM uf_attendance_logs
        WHERE log_date = ${date}
        ORDER BY created_at DESC
      `;
    } else {
      rows = await sql`
        SELECT * FROM uf_attendance_logs
        ORDER BY log_date DESC, created_at DESC
        LIMIT 300
      `;
    }

    const entries = rows.map((r) => ({
      id: r.id,
      date: r.log_date,
      dayName: r.day_name,
      staffName: r.staff_name,
      role: r.role,
      shift: r.shift,
      status: r.status,
      clockInTime: r.clock_in_time,
      clockOutTime: r.clock_out_time,
      minutesLate: Number(r.minutes_late || 0),
      penaltyGhs: Number(r.penalty_ghs || 0),
      monthlyLateCount: Number(r.monthly_late_count || 0),
      monthlyFlagged: Boolean(r.monthly_flagged),
      notes: r.notes || '',
    }));

    return NextResponse.json({ entries });
  } catch (err) {
    console.error('GET /api/attendance error:', err);
    return NextResponse.json(
      { error: 'Failed to load attendance logs' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    await ensureAttendanceTable();
    await ensureWebAuthnTables();
    const sql = getSql();
    const isAdmin = await isAuthenticated();
    const body = await req.json();

    const {
      id,
      date,
      dayName,
      staffName,
      authResponse,
      role,
      shift,
      status,
      clockInTime = '--',
      clockOutTime = '--',
      minutesLate = 0,
      notes = '',
    } = body;

    if (!id || !date || !staffName || !shift || !status) {
      return NextResponse.json(
        { error: 'Missing required attendance fields' },
        { status: 400 }
      );
    }

    const cleanName = String(staffName).trim().toUpperCase();

    // 1. Verify Phone Fingerprint / Face ID signature (unless signed-in Admin overrides)
    if (!isAdmin) {
      if (!authResponse?.id) {
        return NextResponse.json(
          { error: 'Fingerprint verification is required to clock in.' },
          { status: 403 }
        );
      }

      const challengeRows = await sql`
        SELECT challenge FROM uf_webauthn_challenges
        WHERE staff_name = ${cleanName} AND expires_at > NOW()
        LIMIT 1
      `;
      if (challengeRows.length === 0) {
        return NextResponse.json(
          { error: 'Fingerprint session expired. Please try again.' },
          { status: 400 }
        );
      }

      const passkeyRows = await sql`
        SELECT credential_id, public_key, counter, transports
        FROM uf_staff_passkeys
        WHERE credential_id = ${authResponse.id}
          AND UPPER(staff_name) = ${cleanName}
        LIMIT 1
      `;
      if (passkeyRows.length === 0) {
        return NextResponse.json(
          { error: 'Fingerprint does not match this staff member.' },
          { status: 403 }
        );
      }

      const pk = passkeyRows[0];
      const { rpID, origin } = getRpConfig(req);

      const verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challengeRows[0].challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: pk.credential_id,
          publicKey: new Uint8Array(Buffer.from(pk.public_key, 'base64')),
          counter: Number(pk.counter || 0),
          transports: pk.transports || ['internal'],
        },
      });

      if (!verification.verified) {
        return NextResponse.json(
          { error: 'Phone fingerprint verification failed.' },
          { status: 403 }
        );
      }

      await sql`
        UPDATE uf_staff_passkeys
        SET counter = ${verification.authenticationInfo.newCounter}
        WHERE credential_id = ${pk.credential_id}
      `;
      await sql`DELETE FROM uf_webauthn_challenges WHERE staff_name = ${cleanName}`;
    }

    // 2. Prevent duplicate clock-in on the same day
    const duplicateRows = await sql`
      SELECT id FROM uf_attendance_logs
      WHERE log_date = ${date} AND UPPER(staff_name) = ${cleanName}
      LIMIT 1
    `;
    if (duplicateRows.length > 0) {
      return NextResponse.json(
        { error: `${cleanName} has already clocked in for ${date}.` },
        { status: 409 }
      );
    }

    const monthPrefix = String(date).slice(0, 7);
    const monthPattern = `${monthPrefix}-%`;

    const existingLateRows = await sql`
      SELECT id FROM uf_attendance_logs
      WHERE UPPER(staff_name) = ${cleanName}
        AND log_date LIKE ${monthPattern}
        AND status = 'LATE'
    `;

    let penaltyGhs = 0;
    let monthlyLateCount = existingLateRows.length;
    let monthlyFlagged = false;
    let emailSent = false;

    if (status === 'LATE') {
      penaltyGhs = 20;
      monthlyLateCount = existingLateRows.length + 1;
      monthlyFlagged = monthlyLateCount > 2;

      if (monthlyFlagged) {
        const totalPenaltyGhs = monthlyLateCount * 20;
        try {
          emailSent = await sendAdminAlertEmail(
            `[FLAGGED] ${cleanName} exceeded 2 lates in ${monthPrefix}`,
            [
              `URBAN FLAMES — Monthly Attendance Flag Alert`,
              `Staff Member: ${cleanName} (${role || 'Staff'})`,
              `Month: ${monthPrefix}`,
              `Latest Late Date: ${date} at ${clockInTime}`,
              `Total Lates This Month: ${monthlyLateCount} (Flagged for > 2 lates)`,
              `Accumulated Lateness Fines: GHS ${totalPenaltyGhs} (GHS 20 per late)`,
            ]
          );
        } catch (mailErr) {
          console.error('Failed to send monthly late flag email:', mailErr);
        }
      }
    }

    await sql`
      INSERT INTO uf_attendance_logs (
        id, log_date, day_name, staff_name, role, shift,
        status, clock_in_time, clock_out_time, minutes_late,
        penalty_ghs, monthly_late_count, monthly_flagged, notes
      )
      VALUES (
        ${id}, ${date}, ${dayName}, ${cleanName}, ${role || 'Staff'},
        ${shift}, ${status}, ${clockInTime}, ${clockOutTime},
        ${Number(minutesLate) || 0}, ${penaltyGhs}, ${monthlyLateCount},
        ${monthlyFlagged}, ${notes}
      )
    `;

    return NextResponse.json({
      ok: true,
      penaltyGhs,
      monthlyLateCount,
      monthlyFlagged,
      emailSent,
    });
  } catch (err) {
    console.error('POST /api/attendance error:', err);
    return NextResponse.json(
      { error: 'Failed to save attendance record' },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureAttendanceTable();
    const sql = getSql();
    const body = await req.json();

    const id = String(body?.id || '').trim();
    const status = String(body?.status || '').trim().toUpperCase();
    const allowedStatuses = new Set([
      'ON_TIME',
      'LATE',
      'ABSENT',
      'DAY_OFF',
      'LEAVE',
      'MATERNITY_LEAVE',
      'SICK_WITH_EXCUSE',
      'SICK_WITHOUT_EXCUSE',
    ]);

    if (!id || !allowedStatuses.has(status)) {
      return NextResponse.json(
        { error: 'Valid entry id and status are required.' },
        { status: 400 }
      );
    }

    const existingRows = await sql`
      SELECT id, log_date, staff_name
      FROM uf_attendance_logs
      WHERE id = ${id}
      LIMIT 1
    `;
    if (existingRows.length === 0) {
      return NextResponse.json(
        { error: 'Attendance record not found.' },
        { status: 404 }
      );
    }

    const existing = existingRows[0];
    const cleanName = String(existing.staff_name).trim().toUpperCase();
    const monthPrefix = String(existing.log_date).slice(0, 7);
    const monthPattern = `${monthPrefix}-%`;

    const otherLateRows = await sql`
      SELECT id FROM uf_attendance_logs
      WHERE UPPER(staff_name) = ${cleanName}
        AND log_date LIKE ${monthPattern}
        AND status = 'LATE'
        AND id <> ${id}
    `;

    const minutesLate =
      status === 'LATE' ? Math.max(1, Number(body?.minutesLate ?? 5) || 5) : 0;
    const penaltyGhs = status === 'LATE' ? 20 : 0;
    const monthlyLateCount =
      otherLateRows.length + (status === 'LATE' ? 1 : 0);
    const monthlyFlagged = status === 'LATE' && monthlyLateCount > 2;
    const notes =
      typeof body?.notes === 'string' ? body.notes : undefined;

    const updatedRows = await sql`
      UPDATE uf_attendance_logs
      SET
        status = ${status},
        minutes_late = ${minutesLate},
        penalty_ghs = ${penaltyGhs},
        monthly_late_count = ${monthlyLateCount},
        monthly_flagged = ${monthlyFlagged},
        notes = COALESCE(${notes ?? null}, notes)
      WHERE id = ${id}
      RETURNING *
    `;

    const r = updatedRows[0];
    return NextResponse.json({
      ok: true,
      entry: {
        id: r.id,
        date: r.log_date,
        dayName: r.day_name,
        staffName: r.staff_name,
        role: r.role,
        shift: r.shift,
        status: r.status,
        clockInTime: r.clock_in_time,
        clockOutTime: r.clock_out_time,
        minutesLate: Number(r.minutes_late || 0),
        penaltyGhs: Number(r.penalty_ghs || 0),
        monthlyLateCount: Number(r.monthly_late_count || 0),
        monthlyFlagged: Boolean(r.monthly_flagged),
        notes: r.notes || '',
      },
    });
  } catch (err) {
    console.error('PUT /api/attendance error:', err);
    return NextResponse.json(
      { error: 'Failed to update attendance status.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    await ensureAttendanceTable();
    const sql = getSql();
    const body = await req.json();
    const { id, clockOutTime } = body;

    if (!id || !clockOutTime) {
      return NextResponse.json(
        { error: 'Missing id or clockOutTime' },
        { status: 400 }
      );
    }

    await sql`
      UPDATE uf_attendance_logs
      SET clock_out_time = ${clockOutTime}
      WHERE id = ${id}
    `;

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('PATCH /api/attendance error:', err);
    return NextResponse.json(
      { error: 'Failed to record clock out' },
      { status: 500 }
    );
  }
}