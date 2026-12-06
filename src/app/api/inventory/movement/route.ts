import { NextResponse } from 'next/server';
import { sql } from '@/lib/neon';
import { INITIAL_INVENTORY } from '@/data/initialInventory';
import { getTodayISO } from '@/lib/schedule';
import { getCurrentAdmin } from '@/lib/adminAuth';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = String(body?.action || '');
    const type = body?.type as 'ADD_PURCHASE' | 'DAILY_USAGE' | 'WASTE';

    // Require admin authentication for adding stock or resetting baseline
    if (action === 'RESET_BASELINE' || type === 'ADD_PURCHASE') {
      const admin = await getCurrentAdmin();
      if (!admin) {
        return NextResponse.json(
          { error: 'Admin login required.' },
          { status: 401 }
        );
      }
    }

    if (action === 'RESET_BASELINE') {
      await sql`delete from public.requisitions`;
      await sql`delete from public.stock_transactions`;
      await sql`delete from public.inventory_items`;

      for (const item of INITIAL_INVENTORY) {
        await sql`
          insert into public.inventory_items (
            id, name, category, subtopic, unit, unit_cost, available_stock, reorder_level, schedule_days
          )
          values (
            ${item.id},
            ${item.name},
            ${item.category},
            ${item.subtopic ?? null},
            ${item.unit},
            ${item.unitCost ?? null},
            ${item.availableStock},
            ${item.reorderLevel},
            ${item.scheduleDays}
          )
        `;
      }

      return NextResponse.json({ ok: true });
    }

    const itemId = String(body?.itemId || '');
    const qty = Number(body?.quantity);
    const date = String(body?.date || getTodayISO());
    const recordedBy = String(body?.recordedBy || 'Admin').trim() || 'Admin';

    if (!itemId || !qty || qty <= 0 || !['ADD_PURCHASE', 'DAILY_USAGE', 'WASTE'].includes(type)) {
      return NextResponse.json({ error: 'Invalid movement payload.' }, { status: 400 });
    }

    const rows = await sql`
      select id, name, category, unit, unit_cost, available_stock
      from public.inventory_items
      where id = ${itemId}
      limit 1
    `;
    if (rows.length === 0) {
      return NextResponse.json({ error: 'Item not found.' }, { status: 404 });
    }

    const item = rows[0];
    const currentStock = Number(item.available_stock ?? 0);
    const nextStock =
      type === 'ADD_PURCHASE'
        ? Number((currentStock + qty).toFixed(2))
        : Math.max(0, Number((currentStock - qty).toFixed(2)));

    await sql`
      update public.inventory_items
      set available_stock = ${nextStock}, updated_at = now()
      where id = ${itemId}
    `;

    const txId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const defaultNote =
      type === 'ADD_PURCHASE'
        ? 'Added to existing stock'
        : type === 'WASTE'
        ? 'Logged waste'
        : 'Daily usage';
    const note = String(body?.note || '').trim() || defaultNote;

    await sql`
      insert into public.stock_transactions (
        id, date, timestamp, item_id, item_name, category, unit, type, quantity, unit_cost, note, recorded_by
      )
      values (
        ${txId},
        ${date},
        now(),
        ${itemId},
        ${String(item.name)},
        ${String(item.category)},
        ${String(item.unit)},
        ${type},
        ${qty},
        ${item.unit_cost ?? null},
        ${note},
        ${recordedBy}
      )
    `;

    return NextResponse.json({ ok: true, availableStock: nextStock });
  } catch (err) {
    console.error('POST /api/inventory/movement error:', err);
    return NextResponse.json({ error: 'Failed to record movement.' }, { status: 500 });
  }
}