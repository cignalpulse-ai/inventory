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

async function ensureRotaTables() {
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS uf_staff_rota (
      id TEXT PRIMARY KEY,
      staff_name TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'Kitchen / Grill',
      schedule_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export async function GET() {
  try {
    await ensureRotaTables();
    const sql = getSql();
    const rows = await sql`
      SELECT id, staff_name, role, schedule_json
      FROM uf_staff_rota
      ORDER BY staff_name ASC
    `;

    const staff = rows.map((r) => ({
      id: r.id,
      staffName: r.staff_name,
      role: r.role,
      schedule: (r.schedule_json || {}) as Record<string, string>,
    }));

    return NextResponse.json({ staff });
  } catch (err) {
    console.error('GET /api/attendance/rota error:', err);
    return NextResponse.json(
      { error: 'Failed to load staff rota' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAuthenticated())) {
      return NextResponse.json({ error: 'Admin sign-in required' }, { status: 401 });
    }

    await ensureRotaTables();
    const sql = getSql();
    const body = await req.json();

    // Mode A: Add or update a single staff member
    if (body?.action === 'ADD_STAFF') {
      const staffName = String(body.staffName || '').trim();
      const role = String(body.role || 'Kitchen / Grill').trim();
      const schedule = body.schedule || {};

      if (!staffName) {
        return NextResponse.json({ error: 'Staff name is required' }, { status: 400 });
      }

      const id = `staff-${staffName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      await sql`
        INSERT INTO uf_staff_rota (id, staff_name, role, schedule_json, updated_at)
        VALUES (${id}, ${staffName}, ${role}, ${JSON.stringify(schedule)}::jsonb, NOW())
        ON CONFLICT (staff_name)
        DO UPDATE SET
          role = EXCLUDED.role,
          schedule_json = CASE
            WHEN EXCLUDED.schedule_json = '{}'::jsonb THEN uf_staff_rota.schedule_json
            ELSE EXCLUDED.schedule_json
          END,
          updated_at = NOW()
      `;

      return NextResponse.json({ ok: true });
    }

    // Mode B: Bulk upload weekly rota rows
    if (body?.action === 'UPLOAD_ROTA' && Array.isArray(body.rows)) {
      for (const row of body.rows) {
        const staffName = String(row.staffName || '').trim();
        if (!staffName) continue;
        const role = String(row.role || 'Kitchen / Grill').trim();
        const schedule = row.schedule || {};
        const id = `staff-${staffName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

        await sql`
          INSERT INTO uf_staff_rota (id, staff_name, role, schedule_json, updated_at)
          VALUES (${id}, ${staffName}, ${role}, ${JSON.stringify(schedule)}::jsonb, NOW())
          ON CONFLICT (staff_name)
          DO UPDATE SET
            role = EXCLUDED.role,
            schedule_json = EXCLUDED.schedule_json,
            updated_at = NOW()
        `;
      }

      return NextResponse.json({ ok: true, count: body.rows.length });
    }

    return NextResponse.json({ error: 'Invalid rota action' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/attendance/rota error:', err);
    return NextResponse.json(
      { error: 'Failed to save staff rota' },
      { status: 500 }
    );
  }
}