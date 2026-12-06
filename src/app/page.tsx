'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusCircle, Boxes, AlertTriangle, ArrowUpRight, RotateCcw } from 'lucide-react';
import { InventoryStore } from '@/lib/storage';
import { InventoryItem } from '@/types/inventory';
import { AddStockModal } from '@/components/inventory/AddStockModal';
import { InventoryTable } from '@/components/inventory/InventoryTable';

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

  const openModalForItem = (itemId?: string) => {
    if (!isAdmin) return;
    setPreselectedId(itemId || null);
    setModalOpen(true);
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
            Add new stock onto existing items, log daily usage or waste, and view grouped subtopics.
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Baseline
            </button>
            <button
              type="button"
              onClick={() => openModalForItem()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add Stock to Existing Item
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
          <p className="mt-1 text-xs text-stone-400">Across 8 organized categories</p>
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
    </div>
  );
}