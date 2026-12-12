'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  ReceiptText,
  Trash2,
  CheckCircle2,
  Clock,
  UserCheck,
  X,
  PackagePlus,
} from 'lucide-react';
import { getTodayISO } from '@/lib/schedule';

interface Supplier {
  id: string;
  name: string;
  phone: string;
}

interface SupplierProduct {
  id: string;
  supplierId: string;
  productName: string;
  unit: string;
  unitPrice: number;
}

interface ChequeLineItem {
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface ChequeRecord {
  id: string;
  supplierId: string;
  supplierName: string;
  deliveryDate: string;
  items: ChequeLineItem[];
  totalAmount: number;
  chequeNumber: string;
  chequeGivenDate: string;
  pickedUpDate: string;
  pickedUpBy: string;
  status: 'PENDING' | 'ISSUED' | 'PICKED_UP' | string;
  notes: string;
}

export default function ChequesPage() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [cheques, setCheques] = useState<ChequeRecord[]>([]);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [lines, setLines] = useState<ChequeLineItem[]>([
    { productName: '', unit: 'pcs', quantity: 1, unitPrice: 0, lineTotal: 0 },
  ]);
  const [manualAmount, setManualAmount] = useState<string>('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeGivenDate, setChequeGivenDate] = useState('');
  const [pickedUpDate, setPickedUpDate] = useState('');
  const [pickedUpBy, setPickedUpBy] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Add Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');

  // Quick Add Product to Supplier Catalog Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdUnit, setNewProdUnit] = useState('pcs');
  const [newProdPrice, setNewProdPrice] = useState('');

  // Edit Cheque / Pickup Modal
  const [editingCheque, setEditingCheque] = useState<ChequeRecord | null>(null);
  const [editChequeNumber, setEditChequeNumber] = useState('');
  const [editChequeGivenDate, setEditChequeGivenDate] = useState('');
  const [editPickedUpDate, setEditPickedUpDate] = useState('');
  const [editPickedUpBy, setEditPickedUpBy] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [filterSupplierId, setFilterSupplierId] = useState('ALL');

  useEffect(() => {
    setDeliveryDate(getTodayISO());
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => setIsAdmin(Boolean(data?.authenticated)))
      .catch(() => setIsAdmin(false));
  }, []);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch('/api/cheques', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const loadedSuppliers: Supplier[] = data.suppliers || [];
      setSuppliers(loadedSuppliers);
      setProducts(data.products || []);
      setCheques(data.cheques || []);
      setSelectedSupplierId((prev) =>
        loadedSuppliers.some((s) => s.id === prev)
          ? prev
          : loadedSuppliers[0]?.id || ''
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) || null,
    [suppliers, selectedSupplierId]
  );

  const supplierCatalog = useMemo(
    () => products.filter((p) => p.supplierId === selectedSupplierId),
    [products, selectedSupplierId]
  );

  const calculatedTotal = useMemo(
    () =>
      lines.reduce(
        (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0),
        0
      ),
    [lines]
  );

  const effectiveTotalAmount =
    manualAmount.trim() !== '' ? Number(manualAmount) || 0 : calculatedTotal;

  const updateLine = (
    idx: number,
    patch: Partial<ChequeLineItem>
  ) => {
    setLines((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        // Auto-fill price & unit if product matches supplier's saved catalog
        if (patch.productName !== undefined) {
          const match = supplierCatalog.find(
            (p) =>
              p.productName.toLowerCase() === patch.productName!.trim().toLowerCase()
          );
          if (match) {
            next.unit = match.unit;
            next.unitPrice = match.unitPrice;
          }
        }
        next.lineTotal =
          (Number(next.quantity) || 0) * (Number(next.unitPrice) || 0);
        return next;
      })
    );
  };

  const addCatalogProductToLines = (prod: SupplierProduct) => {
    setLines((prev) => {
      const emptyIdx = prev.findIndex((r) => !r.productName.trim());
      const newLine: ChequeLineItem = {
        productName: prod.productName,
        unit: prod.unit,
        quantity: 1,
        unitPrice: prod.unitPrice,
        lineTotal: prod.unitPrice,
      };
      if (emptyIdx !== -1) {
        return prev.map((r, i) => (i === emptyIdx ? newLine : r));
      }
      return [...prev, newLine];
    });
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupplierName.trim() || saving) return;
    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch('/api/cheques', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_SUPPLIER',
          name: newSupplierName.trim().toUpperCase(),
          phone: newSupplierPhone.trim(),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setBanner({ type: 'err', text: d?.error || 'Could not add supplier.' });
        return;
      }
      await loadData();
      setNewSupplierName('');
      setNewSupplierPhone('');
      setSupplierModalOpen(false);
      setBanner({ type: 'ok', text: 'Supplier saved.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCatalogProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierId || !newProdName.trim() || saving) return;
    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch('/api/cheques', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_SUPPLIER_PRODUCT',
          supplierId: selectedSupplierId,
          productName: newProdName.trim(),
          unit: newProdUnit.trim() || 'pcs',
          unitPrice: Number(newProdPrice) || 0,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setBanner({ type: 'err', text: d?.error || 'Could not save product.' });
        return;
      }
      await loadData();
      setNewProdName('');
      setNewProdUnit('pcs');
      setNewProdPrice('');
      setProductModalOpen(false);
      setBanner({
        type: 'ok',
        text: `Product added to ${selectedSupplier?.name || 'supplier'} catalog.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier || saving) return;

    const validLines = lines
      .filter((l) => l.productName.trim())
      .map((l) => ({
        productName: l.productName.trim(),
        unit: l.unit.trim() || 'pcs',
        quantity: Number(l.quantity) || 0,
        unitPrice: Number(l.unitPrice) || 0,
        lineTotal: (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0),
      }));

    if (validLines.length === 0) {
      setBanner({
        type: 'err',
        text: 'Add at least one product brought by the supplier.',
      });
      return;
    }

    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch('/api/cheques', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_CHEQUE',
          supplierId: selectedSupplier.id,
          supplierName: selectedSupplier.name,
          deliveryDate,
          items: validLines,
          totalAmount: effectiveTotalAmount,
          chequeNumber,
          chequeGivenDate,
          pickedUpDate,
          pickedUpBy,
          notes,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ type: 'err', text: data?.error || 'Could not save cheque.' });
        return;
      }

      await loadData();
      setLines([
        { productName: '', unit: 'pcs', quantity: 1, unitPrice: 0, lineTotal: 0 },
      ]);
      setManualAmount('');
      setChequeNumber('');
      setChequeGivenDate('');
      setPickedUpDate('');
      setPickedUpBy('');
      setNotes('');
      setBanner({
        type: 'ok',
        text: `Saved delivery & cheque record for ${selectedSupplier.name} (GHS ${effectiveTotalAmount.toFixed(2)}).`,
      });
    } finally {
      setSaving(false);
    }
  };

  const openEditChequeModal = (chq: ChequeRecord) => {
    setEditingCheque(chq);
    setEditChequeNumber(chq.chequeNumber || '');
    setEditChequeGivenDate(chq.chequeGivenDate || '');
    setEditPickedUpDate(chq.pickedUpDate || '');
    setEditPickedUpBy(chq.pickedUpBy || '');
    setEditNotes(chq.notes || '');
  };

  const handleUpdateChequePickup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCheque || saving) return;
    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch('/api/cheques', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingCheque.id,
          chequeNumber: editChequeNumber,
          chequeGivenDate: editChequeGivenDate,
          pickedUpDate: editPickedUpDate,
          pickedUpBy: editPickedUpBy,
          notes: editNotes,
        }),
      });

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setBanner({ type: 'err', text: d?.error || 'Could not update cheque.' });
        return;
      }

      await loadData();
      setEditingCheque(null);
      setBanner({ type: 'ok', text: 'Cheque & pickup details updated.' });
    } finally {
      setSaving(false);
    }
  };

  const filteredCheques = useMemo(() => {
    if (filterSupplierId === 'ALL') return cheques;
    return cheques.filter((c) => c.supplierId === filterSupplierId);
  }, [cheques, filterSupplierId]);

  const totals = useMemo(() => {
    return cheques.reduce(
      (acc, c) => {
        acc.total += Number(c.totalAmount || 0);
        if (c.status === 'PICKED_UP') acc.pickedUp += Number(c.totalAmount || 0);
        else acc.uncollected += Number(c.totalAmount || 0);
        return acc;
      },
      { total: 0, pickedUp: 0, uncollected: 0 }
    );
  }, [cheques]);

  if (!isAdmin && !loading) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-xs">
        <ReceiptText className="mx-auto h-8 w-8 text-amber-600" />
        <h1 className="mt-3 text-lg font-bold text-stone-900">Admin Access Only</h1>
        <p className="mt-1 text-sm text-stone-500">
          Please sign in as Admin to manage suppliers, deliveries, and cheques.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Supplier Deliveries &amp; Cheques
          </h1>
          <p className="text-sm text-stone-500">
            Add suppliers, record delivered products &amp; unit prices, issue cheques, and log who picked them up.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSupplierModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-stone-950 shadow-xs hover:bg-amber-400 sm:text-sm"
          >
            <Building2 className="h-4 w-4" />
            <span>+ Add Supplier</span>
          </button>

          {selectedSupplier && (
            <button
              type="button"
              onClick={() => setProductModalOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 sm:text-sm"
            >
              <PackagePlus className="h-4 w-4 text-amber-600" />
              <span>Save Supplier Item</span>
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold sm:text-sm ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase text-stone-500">
            Total Suppliers
          </p>
          <p className="mt-1.5 text-2xl font-bold text-stone-900">{suppliers.length}</p>
          <p className="mt-1 text-xs text-stone-400">
            {products.length} supplier item(s) saved
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase text-stone-500">
            Pending / Uncollected
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700">
            GHS {totals.uncollected.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-stone-400">Awaiting cheque pickup</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase text-stone-500">
            Picked Up Cheques
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">
            GHS {totals.pickedUp.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-stone-400">Collected by supplier rep</p>
        </div>
      </div>

      {/* Main Form: Record Delivery & Cheque */}
      {suppliers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <Building2 className="mx-auto h-8 w-8 text-amber-600" />
          <h2 className="mt-2 text-base font-bold text-stone-900">
            Start by adding a supplier
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            Add suppliers like <strong>CARMENSITA</strong>, then enter the products they supply and their prices.
          </p>
          <button
            type="button"
            onClick={() => setSupplierModalOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
          >
            <Plus className="h-4 w-4" />
            Add First Supplier
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleCreateCheque}
          className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <h2 className="text-base font-bold text-stone-900">
              Record Supplier Delivery &amp; Cheque
            </h2>
            <span className="text-xs font-semibold text-stone-500">
              Total: <strong className="text-stone-900">GHS {effectiveTotalAmount.toFixed(2)}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Select Supplier *
              </label>
              <select
                value={selectedSupplierId}
                onChange={(e) => {
                  setSelectedSupplierId(e.target.value);
                  setLines([
                    { productName: '', unit: 'pcs', quantity: 1, unitPrice: 0, lineTotal: 0 },
                  ]);
                  setManualAmount('');
                }}
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-900"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Delivery Date *
              </label>
              <input
                type="date"
                required
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
              />
            </div>
          </div>

          {/* Quick-Pick Chips for Supplier's Saved Products */}
          {supplierCatalog.length > 0 && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3">
              <p className="mb-2 text-[11px] font-bold uppercase text-amber-900">
                {selectedSupplier?.name}&apos;s Saved Products (Tap to add):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {supplierCatalog.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => addCatalogProductToLines(prod)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-amber-100"
                  >
                    <Plus className="h-3 w-3 text-amber-700" />
                    <span>{prod.productName}</span>
                    <span className="text-stone-500">
                      (GHS {prod.unitPrice.toFixed(2)}/{prod.unit})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Delivered Products & Unit Prices */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase text-stone-600">
                Products Brought &amp; Prices *
              </label>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { productName: '', unit: 'pcs', quantity: 1, unitPrice: 0, lineTotal: 0 },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" /> Add Another Product
              </button>
            </div>

            {lines.map((row, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-2.5"
              >
                <div className="col-span-12 sm:col-span-4">
                  <input
                    type="text"
                    required
                    list={`catalog-${selectedSupplierId}`}
                    placeholder="Product (e.g. Sliced Cheese)"
                    value={row.productName}
                    onChange={(e) =>
                      updateLine(idx, { productName: e.target.value })
                    }
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-900"
                  />
                  <datalist id={`catalog-${selectedSupplierId}`}>
                    {supplierCatalog.map((p) => (
                      <option key={p.id} value={p.productName} />
                    ))}
                  </datalist>
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="Qty"
                    value={row.quantity}
                    onChange={(e) =>
                      updateLine(idx, { quantity: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                  />
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="text"
                    placeholder="Unit"
                    value={row.unit}
                    onChange={(e) => updateLine(idx, { unit: e.target.value })}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                  />
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="Price (GHS)"
                    value={row.unitPrice || ''}
                    onChange={(e) =>
                      updateLine(idx, { unitPrice: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                  />
                </div>

                <div className="col-span-10 text-right text-xs font-bold text-stone-800 sm:col-span-1">
                  GHS {((Number(row.quantity) || 0) * (Number(row.unitPrice) || 0)).toFixed(2)}
                </div>

                <div className="col-span-2 flex justify-end sm:col-span-1">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Remove product line"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Cheque Amount, Issue Date & Pickup Details */}
          <div className="grid grid-cols-1 gap-3 border-t border-stone-100 pt-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Cheque Amount (GHS)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder={calculatedTotal.toFixed(2)}
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm font-bold text-stone-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Cheque No.
              </label>
              <input
                type="text"
                placeholder="e.g. CHQ-00142"
                value={chequeNumber}
                onChange={(e) => setChequeNumber(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Date Cheque Given
              </label>
              <input
                type="date"
                value={chequeGivenDate}
                onChange={(e) => setChequeGivenDate(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Date Picked Up
              </label>
              <input
                type="date"
                value={pickedUpDate}
                onChange={(e) => setPickedUpDate(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Picked Up By (Name)
              </label>
              <input
                type="text"
                placeholder="Name of person who collected cheque"
                value={pickedUpBy}
                onChange={(e) => setPickedUpBy(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                Notes (Optional)
              </label>
              <input
                type="text"
                placeholder="Invoice number or remarks"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50"
            >
              <ReceiptText className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Delivery & Cheque'}
            </button>
          </div>
        </form>
      )}

      {/* Cheque & Delivery Register */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <h2 className="text-sm font-bold text-stone-900">
            Cheque &amp; Supplier Ledger ({filteredCheques.length})
          </h2>

          <select
            value={filterSupplierId}
            onChange={(e) => setFilterSupplierId(e.target.value)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800"
          >
            <option value="ALL">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Loading cheques...
          </div>
        ) : filteredCheques.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No supplier deliveries or cheques recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {filteredCheques.map((chq) => (
              <div
                key={chq.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-stone-900">
                      {chq.supplierName}
                    </span>
                    <span className="text-xs text-stone-500">
                      Delivered: {chq.deliveryDate}
                    </span>
                    <span className="rounded-lg bg-stone-100 px-2.5 py-0.5 text-xs font-bold text-stone-900">
                      GHS {Number(chq.totalAmount).toFixed(2)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        chq.status === 'PICKED_UP'
                          ? 'bg-emerald-100 text-emerald-800'
                          : chq.status === 'ISSUED'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {chq.status === 'PICKED_UP' ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" /> PICKED UP
                        </>
                      ) : chq.status === 'ISSUED' ? (
                        <>
                          <ReceiptText className="h-3 w-3" /> CHEQUE ISSUED
                        </>
                      ) : (
                        <>
                          <Clock className="h-3 w-3" /> PENDING CHEQUE
                        </>
                      )}
                    </span>
                  </div>

                  {/* Items list */}
                  <div className="flex flex-wrap gap-1.5 text-xs text-stone-700">
                    {chq.items.map((item, i) => (
                      <span
                        key={i}
                        className="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5"
                      >
                        {item.productName}: <strong>{item.quantity}</strong> {item.unit} @
                        GHS {Number(item.unitPrice).toFixed(2)}
                      </span>
                    ))}
                  </div>

                  {/* Cheque & Pickup metadata */}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                    {chq.chequeNumber && (
                      <span>
                        Cheque #: <strong className="text-stone-800">{chq.chequeNumber}</strong>
                      </span>
                    )}
                    {chq.chequeGivenDate && (
                      <span>
                        Given: <strong className="text-stone-800">{chq.chequeGivenDate}</strong>
                      </span>
                    )}
                    {chq.pickedUpDate && (
                      <span className="inline-flex items-center gap-1 text-emerald-800">
                        <UserCheck className="h-3.5 w-3.5" />
                        Picked up on <strong>{chq.pickedUpDate}</strong>
                        {chq.pickedUpBy ? (
                          <>
                            {' '}
                            by <strong>{chq.pickedUpBy}</strong>
                          </>
                        ) : null}
                      </span>
                    )}
                    {chq.notes && <span>• {chq.notes}</span>}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openEditChequeModal(chq)}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  Update Cheque / Pickup
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal 1: Add Supplier */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Add Supplier</h3>
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Supplier Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. CARMENSITA"
                  value={newSupplierName}
                  onChange={(e) => setNewSupplierName(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Phone Number (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 024XXXXXXX"
                  value={newSupplierPhone}
                  onChange={(e) => setNewSupplierPhone(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupplierModalOpen(false)}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
                >
                  Save Supplier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Save Product to Supplier Catalog */}
      {productModalOpen && selectedSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">
                Add Product for {selectedSupplier.name}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCatalogProduct} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sliced Cheese, Full Chicken, Turkey Wings"
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Unit
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="pcs, packs, kg, box"
                    value={newProdUnit}
                    onChange={(e) => setNewProdUnit(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Default Unit Price (GHS) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="0.00"
                    value={newProdPrice}
                    onChange={(e) => setNewProdPrice(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
                >
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Update Cheque Issuance & Pickup */}
      {editingCheque && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-stone-900">
                  Update Cheque &amp; Pickup
                </h3>
                <p className="text-xs text-stone-500">
                  {editingCheque.supplierName} • GHS{' '}
                  {Number(editingCheque.totalAmount).toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCheque(null)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateChequePickup} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Cheque Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. CHQ-00142"
                  value={editChequeNumber}
                  onChange={(e) => setEditChequeNumber(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Date Cheque Given Out
                </label>
                <input
                  type="date"
                  value={editChequeGivenDate}
                  onChange={(e) => setEditChequeGivenDate(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Date Cheque Was Picked Up
                </label>
                <input
                  type="date"
                  value={editPickedUpDate}
                  onChange={(e) => setEditPickedUpDate(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Who Picked It Up
                </label>
                <input
                  type="text"
                  placeholder="Full name of collector"
                  value={editPickedUpBy}
                  onChange={(e) => setEditPickedUpBy(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Notes
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCheque(null)}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}