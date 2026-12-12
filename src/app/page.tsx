'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PlusCircle,
  PackagePlus,
  Boxes,
  AlertTriangle,
  ArrowUpRight,
  RotateCcw,
  X,
} from 'lucide-react';
import { InventoryStore } from '@/lib/storage';
import { DayOfWeek, InventoryItem } from '@/types/inventory';
import { AddStockModal } from '@/components/inventory/AddStockModal';
import { InventoryTable } from '@/components/inventory/InventoryTable';

const DAYS_OF_WEEK: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export default function InventoryDashboardPage() {
  const [store, setStore] = useState<InventoryStore>({
    items: [],
    transactions: [],
    requisitions: [],
  });
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [preselectedId, setPreselectedId] = useState<string | null>(null);

  // Introduce New Item Modal state
  const [newItemModalOpen, setNewItemModalOpen] = useState(false);
  const [creatingItem, setCreatingItem] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('');
  const [newItemSubtopic, setNewItemSubtopic] = useState('');
  const [newItemUnit, setNewItemUnit] = useState('pcs');
  const [newItemUnitCost, setNewItemUnitCost] = useState('');
  const [newItemOpeningStock, setNewItemOpeningStock] = useState('0');
  const [newItemReorderLevel, setNewItemReorderLevel] = useState('5');
  const [newItemScheduleDays, setNewItemScheduleDays] = useState<DayOfWeek[]>([]);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => setIsAdmin(Boolean(data?.authenticated)))
      .catch(() => setIsAdmin(false));
  }, []);

  const refreshInventory = useCallback(async () => {
    try {
      const res = await fetch('/api/inventory', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setStore((prev) => ({
        items: data.items || [],
        transactions: data.transactions || [],
        requisitions: prev.requisitions,
      }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshInventory();
  }, [refreshInventory]);

  const stats = useMemo(() => {
    const totalItems = store.items.length;
    const lowOrOut = store.items.filter((i) => i.availableStock <= i.reorderLevel).length;
    const totalAdditionsCount = store.transactions.filter(
      (t) => t.type === 'ADD_PURCHASE'
    ).length;

    return { totalItems, lowOrOut, totalAdditionsCount };
  }, [store]);

  const existingCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of store.items) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set).sort();
  }, [store.items]);

  const existingSubtopics = useMemo(() => {
    const set = new Set<string>();
    for (const item of store.items) {
      if (item.subtopic && (!newItemCategory || item.category === newItemCategory)) {
        set.add(item.subtopic);
      }
    }
    return Array.from(set).sort();
  }, [store.items, newItemCategory]);

  const openModalForItem = (itemId?: string) => {
    if (!isAdmin) return;
    setPreselectedId(itemId || null);
    setModalOpen(true);
  };

  const openNewItemModal = () => {
    if (!isAdmin) return;
    setCreateError(null);
    setNewItemName('');
    setNewItemCategory(existingCategories[0] || '');
    setNewItemSubtopic('');
    setNewItemUnit('pcs');
    setNewItemUnitCost('');
    setNewItemOpeningStock('0');
    setNewItemReorderLevel('5');
    setNewItemScheduleDays([]);
    setNewItemModalOpen(true);
  };

  const toggleScheduleDay = (day: DayOfWeek) => {
    setNewItemScheduleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleCreateNewItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || creatingItem || !newItemName.trim()) return;

    setCreatingItem(true);
    setCreateError(null);

    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newItemName.trim(),
          category: newItemCategory.trim(),
          subtopic: newItemSubtopic.trim() || undefined,
          unit: newItemUnit.trim() || 'pcs',
          unitCost:
            newItemUnitCost.trim() !== '' ? Number(newItemUnitCost) : undefined,
          availableStock: Math.max(0, Number(newItemOpeningStock) || 0),
          reorderLevel: Math.max(0, Number(newItemReorderLevel) || 0),
          scheduleDays: newItemScheduleDays,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data?.error || 'Could not add new inventory item.');
        return;
      }

      await refreshInventory();
      setNewItemModalOpen(false);
    } catch {
      setCreateError('Network error while adding item.');
    } finally {
      setCreatingItem(false);
    }
  };

  const handleAddStock = async (payload: {
    itemId: string;
    quantityToAdd: number;
    date: string;
    note: string;
    recordedBy: string;
  }) => {
    await fetch('/api/inventory/movement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ADD_PURCHASE',
        itemId: payload.itemId,
        quantity: payload.quantityToAdd,
        date: payload.date,
        note: payload.note,
        recordedBy: payload.recordedBy,
      }),
    });
    await refreshInventory();
  };

  const handleQuickSubtract = async (
    item: InventoryItem,
    type: 'DAILY_USAGE' | 'WASTE',
    qty: number
  ) => {
    await fetch('/api/inventory/movement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: item.id,
        type,
        quantity: qty,
      }),
    });
    await refreshInventory();
  };

  const handleReset = async () => {
    if (
      window.confirm(
        'Reset inventory back to the initial 287-item baseline and clear logs in Neon?'
      )
    ) {
      await fetch('/api/inventory/movement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RESET_BASELINE' }),
      });
      await refreshInventory();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Live Inventory &amp; Stock Additions
          </h1>
          <p className="text-sm text-stone-500">
            Introduce new items, add stock onto existing items, log daily usage or waste, and view grouped subtopics.
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              title="Reset inventory to baseline"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-100"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              onClick={openNewItemModal}
              className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-400/80 bg-amber-500 px-3.5 text-xs font-bold text-stone-950 shadow-xs transition hover:bg-amber-400 sm:text-sm"
            >
              <PackagePlus className="h-4 w-4 shrink-0" />
              <span>New Item</span>
            </button>

            <button
              type="button"
              onClick={() => openModalForItem()}
              className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 sm:text-sm"
            >
              <PlusCircle className="h-4 w-4 shrink-0" />
              <span>Add Stock</span>
            </button>
          </div>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-semibold uppercase">Master Items</span>
            <Boxes className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-stone-900">{stats.totalItems}</p>
          <p className="mt-1 text-xs text-stone-400">
            Across {existingCategories.length || 8} organized categories
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-semibold uppercase">Low / Out of Stock</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-stone-900">{stats.lowOrOut}</p>
          <p className="mt-1 text-xs text-stone-400">At or below reorder threshold</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-semibold uppercase">Stock Additions Logged</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-stone-900">
            {stats.totalAdditionsCount}
          </p>
          <p className="mt-1 text-xs text-stone-400">Synced live with Neon database</p>
        </div>
      </div>

      {/* Recent Activity Strip */}
      {store.transactions.length > 0 && (
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Latest Stock Movements
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {store.transactions.slice(0, 5).map((tx) => (
              <span
                key={tx.id}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tx.type === 'ADD_PURCHASE'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : tx.type === 'WASTE'
                    ? 'bg-rose-50 text-rose-800 border border-rose-200'
                    : 'bg-stone-100 text-stone-800 border border-stone-200'
                }`}
              >
                <span>{tx.date}</span>
                <span>•</span>
                <strong>{tx.itemName}</strong>
                <span>
                  {tx.type === 'ADD_PURCHASE' ? '+' : '-'}
                  {tx.quantity} {tx.unit}
                </span>
                <span className="opacity-75">({tx.type.replace('_', ' ')})</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Loading inventory from Neon...
        </div>
      ) : (
        <InventoryTable
          items={store.items}
          isAdmin={isAdmin}
          onOpenAddStock={(id) => openModalForItem(id)}
          onQuickSubtract={handleQuickSubtract}
        />
      )}

      {isAdmin && (
        <AddStockModal
          isOpen={modalOpen}
          items={store.items}
          preselectedItemId={preselectedId}
          onClose={() => setModalOpen(false)}
          onAddStock={handleAddStock}
        />
      )}

      {/* Admin Modal: Introduce New Inventory Item */}
      {isAdmin && newItemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <PackagePlus className="h-5 w-5 text-amber-600" />
                <h3 className="text-base font-bold text-stone-900">
                  Introduce New Inventory Item
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNewItemModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateNewItem} className="mt-4 space-y-4">
              {createError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {createError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                  Item Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 14x20 Paper Pouch"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Category *
                  </label>
                  <input
                    type="text"
                    required
                    list="inventory-categories"
                    placeholder="Select or type category"
                    value={newItemCategory}
                    onChange={(e) => setNewItemCategory(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                  <datalist id="inventory-categories">
                    {existingCategories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Subtopic (Optional)
                  </label>
                  <input
                    type="text"
                    list="inventory-subtopics"
                    placeholder="e.g. Packaging, Spirits"
                    value={newItemSubtopic}
                    onChange={(e) => setNewItemSubtopic(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                  <datalist id="inventory-subtopics">
                    {existingSubtopics.map((sub) => (
                      <option key={sub} value={sub} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Unit *
                  </label>
                  <input
                    type="text"
                    required
                    list="inventory-units"
                    placeholder="pcs, packs..."
                    value={newItemUnit}
                    onChange={(e) => setNewItemUnit(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                  <datalist id="inventory-units">
                    <option value="pcs" />
                    <option value="packs" />
                    <option value="bottles" />
                    <option value="cans" />
                    <option value="crates" />
                    <option value="kg" />
                    <option value="g" />
                    <option value="liters" />
                    <option value="bags" />
                    <option value="boxes" />
                  </datalist>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Unit Cost (GHS)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional"
                    value={newItemUnitCost}
                    onChange={(e) => setNewItemUnitCost(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Opening Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={newItemOpeningStock}
                    onChange={(e) => setNewItemOpeningStock(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Reorder Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={newItemReorderLevel}
                    onChange={(e) => setNewItemReorderLevel(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase text-stone-600">
                  Requisition Schedule Days (Optional)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = newItemScheduleDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleScheduleDay(day)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        {day.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewItemModalOpen(false)}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingItem || !newItemName.trim()}
                  className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {creatingItem ? 'Saving Item...' : 'Save New Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}