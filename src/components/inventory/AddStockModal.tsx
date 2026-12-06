'use client';

import React, { useEffect, useState } from 'react';
import { X, PlusCircle, CheckCircle2 } from 'lucide-react';
import { InventoryItem } from '@/types/inventory';
import { getTodayISO } from '@/lib/schedule';

interface AddStockModalProps {
  isOpen: boolean;
  items: InventoryItem[];
  preselectedItemId?: string | null;
  onClose: () => void;
  onAddStock: (payload: {
    itemId: string;
    quantityToAdd: number;
    date: string;
    note: string;
    recordedBy: string;
  }) => void;
}

export function AddStockModal({
  isOpen,
  items,
  preselectedItemId,
  onClose,
  onAddStock,
}: AddStockModalProps) {
  const [selectedId, setSelectedId] = useState<string>(
    preselectedItemId || items[0]?.id || ''
  );
  const [quantityToAdd, setQuantityToAdd] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [recordedBy, setRecordedBy] = useState<string>('Admin');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const selectedItem = items.find((i) => i.id === selectedId);

  useEffect(() => {
    if (isOpen) {
      setDate((prev) => prev || getTodayISO());
    }
  }, [isOpen]);

  useEffect(() => {
    if (preselectedItemId) {
      setSelectedId(preselectedItemId);
    } else if (!selectedId && items.length > 0) {
      setSelectedId(items[0].id);
    }
  }, [preselectedItemId, items, selectedId]);

  if (!isOpen) return null;

  const qtyNum = parseFloat(quantityToAdd) || 0;
  const projectedStock = selectedItem
    ? Number((selectedItem.availableStock + qtyNum).toFixed(2))
    : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || qtyNum <= 0) return;

    const effectiveDate = date || getTodayISO();

    onAddStock({
      itemId: selectedItem.id,
      quantityToAdd: qtyNum,
      date: effectiveDate,
      note: note || `Added ${qtyNum} ${selectedItem.unit} to existing stock`,
      recordedBy: recordedBy || 'Admin',
    });

    setSavedBanner(
      `Added +${qtyNum} ${selectedItem.unit} to ${selectedItem.name} (New Stock: ${projectedStock} ${selectedItem.unit})`
    );
    setQuantityToAdd('');
    setNote('');

    setTimeout(() => {
      setSavedBanner(null);
    }, 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <PlusCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Add to Available Stock
              </h2>
              <p className="text-xs text-stone-500">
                Increases current available quantity on an existing item
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {savedBanner && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{savedBanner}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
              Select Existing Item
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.category}) — Now: {item.availableStock} {item.unit}
                </option>
              ))}
            </select>
          </div>

          {selectedItem && (
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-center">
              <div>
                <p className="text-[11px] font-medium text-stone-500">Current Stock</p>
                <p className="mt-0.5 text-sm font-bold text-stone-900">
                  {selectedItem.availableStock} {selectedItem.unit}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-stone-500">Adding (+)</p>
                <p className="mt-0.5 text-sm font-bold text-emerald-700">
                  +{qtyNum} {selectedItem.unit}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-stone-500">New Total</p>
                <p className="mt-0.5 text-sm font-bold text-amber-700">
                  {projectedStock} {selectedItem.unit}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Quantity to Add ({selectedItem?.unit || 'unit'})
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                placeholder="e.g. 15"
                value={quantityToAdd}
                onChange={(e) => setQuantityToAdd(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Recorded By
              </label>
              <input
                type="text"
                value={recordedBy}
                onChange={(e) => setRecordedBy(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Supplier / Delivery Note
              </label>
              <input
                type="text"
                placeholder="e.g. Morning delivery from supplier"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Done
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <PlusCircle className="h-4 w-4" />
              Save Addition
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}