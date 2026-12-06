import { NextResponse } from 'next/server';
import { sql } from '@/lib/neon';
import { INITIAL_INVENTORY } from '@/data/initialInventory';
import { DayOfWeek, InventoryCategory, InventoryItem, StockTransaction } from '@/types/inventory';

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

    return NextResponse.json({ items, transactions });
  } catch (err) {
    console.error('GET /api/inventory error:', err);
    return NextResponse.json({ error: 'Failed to load inventory.' }, { status: 500 });
  }
}