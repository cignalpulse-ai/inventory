import { NextResponse } from 'next/server';
import { sql } from '@/lib/neon';
import { getCurrentAdmin } from '@/lib/adminAuth';
import { getDayNameFromDate, getTodayISO } from '@/lib/schedule';
import {
  DayOfWeek,
  InventoryCategory,
  InventoryItem,
  RequisitionEntry,
  StockTransaction,
} from '@/types/inventory';

export async function GET() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const itemRows = await sql`
      select id, name, category, subtopic, unit, unit_cost, available_stock, reorder_level, schedule_days
      from public.inventory_items
      order by id asc
    `;

    const txRows = await sql`
      select id, date::text as date, timestamp::text as timestamp, item_id, item_name,
             category, unit, type, quantity, unit_cost, note, recorded_by
      from public.stock_transactions
      order by timestamp desc
    `;

    const reqRows = await sql`
      select id, date::text as date, day_of_week, item_id, item_name, category, unit,
             qty_requested, qty_issued, qty_used, qty_waste, status, requested_by, issued_by, notes
      from public.requisitions
      order by date desc, id desc
    `;

    const items: InventoryItem[] = itemRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      category: r.category as InventoryCategory,
      subtopic: r.subtopic ? String(r.subtopic) : undefined,
      unit: String(r.unit),
      unitCost: r.unit_cost !== null && r.unit_cost !== undefined ? Number(r.unit_cost) : undefined,
      availableStock: Number(r.available_stock ?? 0),
      reorderLevel: Number(r.reorder_level ?? 5),
      scheduleDays: Array.isArray(r.schedule_days) ? (r.schedule_days as DayOfWeek[]) : [],
    }));

    const transactions: StockTransaction[] = txRows.map((t) => ({
      id: String(t.id),
      date: String(t.date),
      timestamp: String(t.timestamp),
      itemId: String(t.item_id),
      itemName: String(t.item_name),
      category: t.category as InventoryCategory,
      unit: String(t.unit),
      type: t.type as StockTransaction['type'],
      quantity: Number(t.quantity ?? 0),
      unitCost: t.unit_cost !== null && t.unit_cost !== undefined ? Number(t.unit_cost) : undefined,
      note: t.note ? String(t.note) : undefined,
      recordedBy: String(t.recorded_by || 'Admin'),
    }));

    const requisitions: RequisitionEntry[] = reqRows.map((r) => ({
      id: String(r.id),
      date: String(r.date),
      dayOfWeek: r.day_of_week as DayOfWeek,
      itemId: String(r.item_id),
      itemName: String(r.item_name),
      category: r.category as InventoryCategory,
      unit: String(r.unit),
      qtyRequested: Number(r.qty_requested ?? 0),
      qtyIssued: Number(r.qty_issued ?? 0),
      qtyUsed: Number(r.qty_used ?? 0),
      qtyWaste: Number(r.qty_waste ?? 0),
      status: r.status as RequisitionEntry['status'],
      requestedBy: String(r.requested_by || 'Administrator'),
      issuedBy: r.issued_by ? String(r.issued_by) : undefined,
      notes: r.notes ? String(r.notes) : undefined,
    }));

    return NextResponse.json({ items, transactions, requisitions });
  } catch (err) {
    console.error('GET /api/admin/store error:', err);
    return NextResponse.json({ error: 'Failed to load admin store.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const op = String(body?.op || '');

    if (op === 'CREATE_REQUISITION') {
      const itemId = String(body?.itemId || '');
      const qtyReq = Math.max(0, Number(body?.qtyRequested) || 0);
      const qtyWaste = Math.max(0, Number(body?.qtyWaste) || 0);
      if (!itemId || (qtyReq <= 0 && qtyWaste <= 0)) {
        return NextResponse.json({ error: 'Invalid requisition values.' }, { status: 400 });
      }

      const itemRows = await sql`
        select id, name, category, unit
        from public.inventory_items
        where id = ${itemId}
        limit 1
      `;
      if (itemRows.length === 0) {
        return NextResponse.json({ error: 'Item not found.' }, { status: 404 });
      }

      const item = itemRows[0];
      const date = String(body?.date || getTodayISO());
      const dayOfWeek = getDayNameFromDate(date);
      const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      await sql`
        insert into public.requisitions (
          id, date, day_of_week, item_id, item_name, category, unit,
          qty_requested, qty_issued, qty_used, qty_waste, status, requested_by, notes
        )
        values (
          ${id},
          ${date},
          ${dayOfWeek},
          ${itemId},
          ${String(item.name)},
          ${String(item.category)},
          ${String(item.unit)},
          ${qtyReq},
          0,
          0,
          ${qtyWaste},
          'REQUESTED',
          ${String(body?.requestedBy || 'Administrator').trim() || 'Administrator'},
          ${String(body?.notes || '').trim()}
        )
      `;

      return NextResponse.json({ ok: true, id });
    }

    if (op === 'UPDATE_FULFILLMENT') {
      const requisitionId = String(body?.requisitionId || '');
      const nextIssued = Math.max(0, Number(body?.qtyIssued) || 0);
      const nextUsed = Math.max(0, Number(body?.qtyUsed) || 0);
      const nextWaste = Math.max(0, Number(body?.qtyWaste) || 0);

      const reqRows = await sql`
        select *
        from public.requisitions
        where id = ${requisitionId}
        limit 1
      `;
      if (reqRows.length === 0) {
        return NextResponse.json({ error: 'Requisition not found.' }, { status: 404 });
      }

      const target = reqRows[0];
      const prevIssued = Number(target.qty_issued ?? 0);
      const issuedDelta = Number((nextIssued - prevIssued).toFixed(2));

      if (issuedDelta !== 0) {
        const itemRows = await sql`
          select available_stock, unit_cost
          from public.inventory_items
          where id = ${String(target.item_id)}
          limit 1
        `;
        const currentStock = Number(itemRows[0]?.available_stock ?? 0);
        const adjusted = Math.max(0, Number((currentStock - issuedDelta).toFixed(2)));

        await sql`
          update public.inventory_items
          set available_stock = ${adjusted}, updated_at = now()
          where id = ${String(target.item_id)}
        `;

        const txId = `tx-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await sql`
          insert into public.stock_transactions (
            id, date, timestamp, item_id, item_name, category, unit, type, quantity, unit_cost, note, recorded_by
          )
          values (
            ${txId},
            ${String(target.date)},
            now(),
            ${String(target.item_id)},
            ${String(target.item_name)},
            ${String(target.category)},
            ${String(target.unit)},
            ${issuedDelta > 0 ? 'DAILY_USAGE' : 'ADD_PURCHASE'},
            ${Math.abs(issuedDelta)},
            ${itemRows[0]?.unit_cost ?? null},
            ${
              issuedDelta > 0
                ? `Issued for requisition (${String(target.day_of_week)})`
                : `Returned/adjusted requisition (${String(target.day_of_week)})`
            },
            ${String(body?.issuedBy || target.issued_by || 'Store / Admin').trim() || 'Store / Admin'}
          )
        `;
      }

      const hasOutcome = nextUsed > 0 || nextWaste > 0;
      const status = hasOutcome ? 'COMPLETED' : nextIssued > 0 ? 'ISSUED' : 'REQUESTED';
      const issuedBy = String(body?.issuedBy || target.issued_by || 'Store / Admin').trim() || 'Store / Admin';
      const notes = body?.notes !== undefined ? String(body.notes) : String(target.notes || '');

      await sql`
        update public.requisitions
        set qty_issued = ${nextIssued},
            qty_used = ${nextUsed},
            qty_waste = ${nextWaste},
            status = ${status},
            issued_by = ${issuedBy},
            notes = ${notes}
        where id = ${requisitionId}
      `;

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unsupported operation.' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/admin/store error:', err);
    return NextResponse.json({ error: 'Admin store operation failed.' }, { status: 500 });
  }
}