import { NextResponse, connection } from 'next/server';
import { sql } from '@/lib/neon';
import { INITIAL_INVENTORY } from '@/data/initialInventory';
import {
  DayOfWeek,
  InventoryCategory,
  InventoryItem,
  StockTransaction,
} from '@/types/inventory';

async function ensureSeeded() {
  const existing = await sql`select count(*)::int as cnt from public.inventory_items`;
  if ((existing[0]?.cnt ?? 0) > 0) return;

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
      on conflict (id) do nothing
    `;
  }
}

export async function GET() {
  await connection();

  try {
    await ensureSeeded();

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
      limit 25
    `;

    const items: InventoryItem[] = itemRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      category: r.category as InventoryCategory,
      subtopic: r.subtopic ? String(r.subtopic) : undefined,
      unit: String(r.unit),
      unitCost:
        r.unit_cost !== null && r.unit_cost !== undefined
          ? Number(r.unit_cost)
          : undefined,
      availableStock: Number(r.available_stock ?? 0),
      reorderLevel: Number(r.reorder_level ?? 5),
      scheduleDays: Array.isArray(r.schedule_days)
        ? (r.schedule_days as DayOfWeek[])
        : [],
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
      unitCost:
        t.unit_cost !== null && t.unit_cost !== undefined
          ? Number(t.unit_cost)
          : undefined,
      note: t.note ? String(t.note) : undefined,
      recordedBy: String(t.recorded_by || 'Admin'),
    }));

    return NextResponse.json({ items, transactions });
  } catch (err) {
    console.error('GET /api/inventory error:', err);
    return NextResponse.json(
      { error: 'Failed to load inventory.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const category = String(body.category || '').trim() as InventoryCategory;
    const subtopic = body.subtopic ? String(body.subtopic).trim() : null;
    const unit = String(body.unit || 'pcs').trim();
    const unitCost =
      body.unitCost !== undefined &&
      body.unitCost !== null &&
      String(body.unitCost).trim() !== ''
        ? Number(body.unitCost)
        : null;
    const availableStock = Math.max(0, Number(body.availableStock ?? 0) || 0);
    const reorderLevel = Math.max(0, Number(body.reorderLevel ?? 5) || 0);
    const scheduleDays: DayOfWeek[] = Array.isArray(body.scheduleDays)
      ? body.scheduleDays
      : [];

    if (!name || !category || !unit) {
      return NextResponse.json(
        { error: 'Item name, category, and unit are required.' },
        { status: 400 }
      );
    }

    const duplicate = await sql`
      select id from public.inventory_items
      where lower(trim(name)) = lower(${name})
      limit 1
    `;

    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `"${name}" already exists in inventory.` },
        { status: 409 }
      );
    }

    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    const id = `item-${slug || 'custom'}-${Date.now().toString(36)}`;

    await sql`
      insert into public.inventory_items (
        id, name, category, subtopic, unit, unit_cost, available_stock, reorder_level, schedule_days
      )
      values (
        ${id},
        ${name},
        ${category},
        ${subtopic},
        ${unit},
        ${Number.isFinite(unitCost) ? unitCost : null},
        ${availableStock},
        ${reorderLevel},
        ${scheduleDays}
      )
    `;

    if (availableStock > 0) {
      const todayISO = new Date().toISOString().slice(0, 10);
      const txId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await sql`
        insert into public.stock_transactions (
          id, date, timestamp, item_id, item_name, category, unit, type, quantity, unit_cost, note, recorded_by
        )
        values (
          ${txId},
          ${todayISO},
          now(),
          ${id},
          ${name},
          ${category},
          ${unit},
          'ADD_PURCHASE',
          ${availableStock},
          ${Number.isFinite(unitCost) ? unitCost : null},
          'Initial opening stock for new item',
          'Admin'
        )
      `;
    }

    return NextResponse.json({
      ok: true,
      item: {
        id,
        name,
        category,
        subtopic: subtopic ?? undefined,
        unit,
        unitCost: Number.isFinite(unitCost) && unitCost !== null ? unitCost : undefined,
        availableStock,
        reorderLevel,
        scheduleDays,
      },
    });
  } catch (err) {
    console.error('POST /api/inventory error:', err);
    return NextResponse.json(
      { error: 'Failed to create inventory item.' },
      { status: 500 }
    );
  }
}