import { NextResponse, connection } from 'next/server';
import { sql } from '@/lib/neon';

async function ensureChequeTables() {
  await sql`
    CREATE TABLE IF NOT EXISTS public.uf_suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      phone TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS public.uf_supplier_products (
      id TEXT PRIMARY KEY,
      supplier_id TEXT NOT NULL REFERENCES public.uf_suppliers(id) ON DELETE CASCADE,
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS public.uf_cheques (
      id TEXT PRIMARY KEY,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      cheque_number TEXT,
      cheque_given_date TEXT,
      picked_up_date TEXT,
      picked_up_by TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
}

export async function GET() {
  await connection();

  try {
    await ensureChequeTables();

    const suppliers = await sql`
      SELECT id, name, phone
      FROM public.uf_suppliers
      ORDER BY name ASC
    `;

    const products = await sql`
      SELECT id, supplier_id, product_name, unit, unit_price
      FROM public.uf_supplier_products
      ORDER BY product_name ASC
    `;

    const cheques = await sql`
      SELECT id, supplier_id, supplier_name, delivery_date, items,
             total_amount, cheque_number, cheque_given_date,
             picked_up_date, picked_up_by, status, notes
      FROM public.uf_cheques
      ORDER BY delivery_date DESC, created_at DESC
    `;

    return NextResponse.json({
      suppliers: suppliers.map((s) => ({
        id: String(s.id),
        name: String(s.name),
        phone: s.phone ? String(s.phone) : '',
      })),
      products: products.map((p) => ({
        id: String(p.id),
        supplierId: String(p.supplier_id),
        productName: String(p.product_name),
        unit: String(p.unit || 'pcs'),
        unitPrice: Number(p.unit_price ?? 0),
      })),
      cheques: cheques.map((c) => ({
        id: String(c.id),
        supplierId: String(c.supplier_id),
        supplierName: String(c.supplier_name),
        deliveryDate: String(c.delivery_date),
        items: Array.isArray(c.items) ? c.items : [],
        totalAmount: Number(c.total_amount ?? 0),
        chequeNumber: c.cheque_number ? String(c.cheque_number) : '',
        chequeGivenDate: c.cheque_given_date ? String(c.cheque_given_date) : '',
        pickedUpDate: c.picked_up_date ? String(c.picked_up_date) : '',
        pickedUpBy: c.picked_up_by ? String(c.picked_up_by) : '',
        status: String(c.status || 'PENDING'),
        notes: c.notes ? String(c.notes) : '',
      })),
    });
  } catch (err) {
    console.error('GET /api/cheques error:', err);
    return NextResponse.json(
      { error: 'Failed to load cheques data.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    await ensureChequeTables();
    const body = await req.json();
    const action = String(body.action || '');

    // 1. Add a new supplier (e.g., CARMENSITA)
    if (action === 'ADD_SUPPLIER') {
      const name = String(body.name || '').trim().toUpperCase();
      const phone = String(body.phone || '').trim();
      if (!name) {
        return NextResponse.json(
          { error: 'Supplier name is required.' },
          { status: 400 }
        );
      }

      const id = `sup-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
      await sql`
        INSERT INTO public.uf_suppliers (id, name, phone)
        VALUES (${id}, ${name}, ${phone || null})
        ON CONFLICT (name) DO UPDATE SET phone = COALESCE(EXCLUDED.phone, public.uf_suppliers.phone)
      `;

      return NextResponse.json({ ok: true });
    }

    // 2. Add or update a product in a supplier's catalog
    if (action === 'ADD_SUPPLIER_PRODUCT') {
      const supplierId = String(body.supplierId || '').trim();
      const productName = String(body.productName || '').trim();
      const unit = String(body.unit || 'pcs').trim();
      const unitPrice = Math.max(0, Number(body.unitPrice ?? 0) || 0);

      if (!supplierId || !productName) {
        return NextResponse.json(
          { error: 'Supplier and product name are required.' },
          { status: 400 }
        );
      }

      const existing = await sql`
        SELECT id FROM public.uf_supplier_products
        WHERE supplier_id = ${supplierId} AND LOWER(TRIM(product_name)) = LOWER(${productName})
        LIMIT 1
      `;

      if (existing.length > 0) {
        await sql`
          UPDATE public.uf_supplier_products
          SET unit = ${unit}, unit_price = ${unitPrice}
          WHERE id = ${existing[0].id}
        `;
      } else {
        const id = `sprod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        await sql`
          INSERT INTO public.uf_supplier_products (id, supplier_id, product_name, unit, unit_price)
          VALUES (${id}, ${supplierId}, ${productName}, ${unit}, ${unitPrice})
        `;
      }

      return NextResponse.json({ ok: true });
    }

    // 3. Record a supplier delivery + cheque entry
    if (action === 'ADD_CHEQUE') {
      const supplierId = String(body.supplierId || '').trim();
      const supplierName = String(body.supplierName || '').trim().toUpperCase();
      const deliveryDate = String(body.deliveryDate || '').trim();
      const items = Array.isArray(body.items) ? body.items : [];
      const totalAmount = Math.max(0, Number(body.totalAmount ?? 0) || 0);
      const chequeNumber = String(body.chequeNumber || '').trim();
      const chequeGivenDate = String(body.chequeGivenDate || '').trim();
      const pickedUpDate = String(body.pickedUpDate || '').trim();
      const pickedUpBy = String(body.pickedUpBy || '').trim();
      const notes = String(body.notes || '').trim();

      if (!supplierId || !supplierName || !deliveryDate || items.length === 0) {
        return NextResponse.json(
          { error: 'Supplier, delivery date, and at least one product are required.' },
          { status: 400 }
        );
      }

      const status = pickedUpDate
        ? 'PICKED_UP'
        : chequeGivenDate || chequeNumber
        ? 'ISSUED'
        : 'PENDING';

      // Save/update each product's latest price under this supplier automatically
      for (const line of items) {
        const pName = String(line.productName || '').trim();
        const pUnit = String(line.unit || 'pcs').trim();
        const pPrice = Math.max(0, Number(line.unitPrice ?? 0) || 0);
        if (!pName) continue;

        const existing = await sql`
          SELECT id FROM public.uf_supplier_products
          WHERE supplier_id = ${supplierId} AND LOWER(TRIM(product_name)) = LOWER(${pName})
          LIMIT 1
        `;

        if (existing.length > 0) {
          await sql`
            UPDATE public.uf_supplier_products
            SET unit = ${pUnit}, unit_price = ${pPrice}
            WHERE id = ${existing[0].id}
          `;
        } else {
          const pId = `sprod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          await sql`
            INSERT INTO public.uf_supplier_products (id, supplier_id, product_name, unit, unit_price)
            VALUES (${pId}, ${supplierId}, ${pName}, ${pUnit}, ${pPrice})
          `;
        }
      }

      const id = `chq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await sql`
        INSERT INTO public.uf_cheques (
          id, supplier_id, supplier_name, delivery_date, items,
          total_amount, cheque_number, cheque_given_date,
          picked_up_date, picked_up_by, status, notes
        )
        VALUES (
          ${id},
          ${supplierId},
          ${supplierName},
          ${deliveryDate},
          ${JSON.stringify(items)}::jsonb,
          ${totalAmount},
          ${chequeNumber || null},
          ${chequeGivenDate || null},
          ${pickedUpDate || null},
          ${pickedUpBy || null},
          ${status},
          ${notes || null}
        )
      `;

      return NextResponse.json({ ok: true, id });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/cheques error:', err);
    return NextResponse.json(
      { error: 'Failed to save cheque record.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    await ensureChequeTables();
    const body = await req.json();
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Cheque ID is required.' }, { status: 400 });
    }

    const chequeNumber = String(body.chequeNumber || '').trim();
    const chequeGivenDate = String(body.chequeGivenDate || '').trim();
    const pickedUpDate = String(body.pickedUpDate || '').trim();
    const pickedUpBy = String(body.pickedUpBy || '').trim();
    const notes = String(body.notes || '').trim();

    const status = pickedUpDate
      ? 'PICKED_UP'
      : chequeGivenDate || chequeNumber
      ? 'ISSUED'
      : 'PENDING';

    await sql`
      UPDATE public.uf_cheques
      SET
        cheque_number = ${chequeNumber || null},
        cheque_given_date = ${chequeGivenDate || null},
        picked_up_date = ${pickedUpDate || null},
        picked_up_by = ${pickedUpBy || null},
        status = ${status},
        notes = ${notes || null}
      WHERE id = ${id}
    `;

    return NextResponse.json({ ok: true, status });
  } catch (err) {
    console.error('PATCH /api/cheques error:', err);
    return NextResponse.json(
      { error: 'Failed to update cheque details.' },
      { status: 500 }
    );
  }
}