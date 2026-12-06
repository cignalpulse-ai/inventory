import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { neon } from '@neondatabase/serverless';

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  return neon(url);
}

async function isAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  return Boolean(cookieStore.get('uf_admin_session')?.value);
}

function getWeekdayName(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function POST(req: Request) {
  try {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ error: 'Admin sign-in required' }, { status: 401 });
    }

    const sql = getSql();
    const body = await req.json().catch(() => ({}));
    const month = String(body.month || getTodayISO().slice(0, 7)); // YYYY-MM
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthIdx = Number(monthStr) - 1;

    if (!year || monthIdx < 0 || monthIdx > 11) {
      return NextResponse.json({ error: 'Invalid month format' }, { status: 400 });
    }

    const staffRows = await sql`
      SELECT staff_name, role, schedule_json FROM uf_staff_rota
    `;
    if (staffRows.length === 0) {
      return NextResponse.json({ ok: true, createdAbsents: 0 });
    }

    const monthPattern = `${month}-%`;
    const existingLogs = await sql`
      SELECT log_date, staff_name FROM uf_attendance_logs
      WHERE log_date LIKE ${monthPattern}
    `;

    const loggedSet = new Set(
      existingLogs.map(
        (r) => `${String(r.log_date)}::${String(r.staff_name).trim().toUpperCase()}`
      )
    );

    const todayISO = getTodayISO();
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    let createdAbsents = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dd = String(day).padStart(2, '0');
      const dateISO = `${month}-${dd}`;
      if (dateISO > todayISO) break;

      const dayName = getWeekdayName(dateISO);

      for (const staff of staffRows) {
        const schedule = (staff.schedule_json || {}) as Record<string, string>;
        const assigned = schedule[dayName];
        if (!assigned || assigned === 'DAY_OFF') continue;

        const cleanName = String(staff.staff_name).trim();
        const key = `${dateISO}::${cleanName.toUpperCase()}`;
        if (loggedSet.has(key)) continue;

        const shiftVal = assigned === 'AFTERNOON' ? 'AFTERNOON' : 'MORNING';
        const id = `abs-${dateISO}-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

        await sql`
          INSERT INTO uf_attendance_logs (
            id, log_date, day_name, staff_name, role, shift,
            status, clock_in_time, clock_out_time, minutes_late,
            penalty_ghs, monthly_late_count, monthly_flagged, notes
          )
          VALUES (
            ${id}, ${dateISO}, ${dayName}, ${cleanName},
            ${staff.role || 'Staff'}, ${shiftVal}, 'ABSENT',
            '--', '--', 0, 0, 0, FALSE,
            'Auto-recorded absent (scheduled on duty without clock-in)'
          )
          ON CONFLICT (id) DO NOTHING
        `;

        loggedSet.add(key);
        createdAbsents += 1;
      }
    }

    return NextResponse.json({ ok: true, month, createdAbsents });
  } catch (err) {
    console.error('POST /api/attendance/reconcile error:', err);
    return NextResponse.json(
      { error: 'Failed to reconcile absentees' },
      { status: 500 }
    );
  }
}