'use client';

import { INITIAL_INVENTORY } from '@/data/initialInventory';
import {
  DayOfWeek,
  InventoryCategory,
  InventoryItem,
  RequisitionEntry,
  StockTransaction,
} from '@/types/inventory';
import { getDayNameFromDate, getTodayISO } from './schedule';

const STORAGE_KEYS = {
  ITEMS: 'uf_inventory_items_v1',
  TXS: 'uf_stock_transactions_v1',
  REQS: 'uf_requisitions_v1',
};

export interface InventoryStore {
  items: InventoryItem[];
  transactions: StockTransaction[];
  requisitions: RequisitionEntry[];
}

export function loadStore(): InventoryStore {
  if (typeof window === 'undefined') {
    return { items: INITIAL_INVENTORY, transactions: [], requisitions: [] };
  }

  try {
    const rawItems = localStorage.getItem(STORAGE_KEYS.ITEMS);
    const rawTxs = localStorage.getItem(STORAGE_KEYS.TXS);
    const rawReqs = localStorage.getItem(STORAGE_KEYS.REQS);

    const items: InventoryItem[] = rawItems ? JSON.parse(rawItems) : INITIAL_INVENTORY;
    if (!rawItems) {
      localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify(INITIAL_INVENTORY));
    }

    return {
      items,
      transactions: rawTxs ? JSON.parse(rawTxs) : [],
      requisitions: rawReqs ? JSON.parse(rawReqs) : [],
    };
  } catch {
    return { items: INITIAL_INVENTORY, transactions: [], requisitions: [] };
  }
}

export function saveStore(store: InventoryStore): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify(store.items));
  localStorage.setItem(STORAGE_KEYS.TXS, JSON.stringify(store.transactions));
  localStorage.setItem(STORAGE_KEYS.REQS, JSON.stringify(store.requisitions));
}

export function resetStoreToMaster(): InventoryStore {
  const fresh: InventoryStore = {
    items: INITIAL_INVENTORY,
    transactions: [],
    requisitions: [],
  };
  saveStore(fresh);
  return fresh;
}

/**
 * Adds quantity directly onto an existing available item.
 */
export function addStockToItem(
  store: InventoryStore,
  params: {
    itemId: string;
    quantityToAdd: number;
    date?: string;
    note?: string;
    recordedBy?: string;
  }
): InventoryStore {
  const qty = Number(params.quantityToAdd);
  if (!qty || qty <= 0) return store;

  const date = params.date || getTodayISO();
  const recordedBy = params.recordedBy?.trim() || 'Admin';
  let targetItem: InventoryItem | undefined;

  const updatedItems = store.items.map((item) => {
    if (item.id !== params.itemId) return item;
    const nextItem: InventoryItem = {
      ...item,
      availableStock: Number((item.availableStock + qty).toFixed(2)),
    };
    targetItem = nextItem;
    return nextItem;
  });

  if (!targetItem) return store;

  const tx: StockTransaction = {
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date,
    timestamp: new Date().toISOString(),
    itemId: targetItem.id,
    itemName: targetItem.name,
    category: targetItem.category,
    unit: targetItem.unit,
    type: 'ADD_PURCHASE',
    quantity: qty,
    unitCost: targetItem.unitCost ?? 0,
    note: params.note?.trim() || 'Added to existing stock',
    recordedBy,
  };

  const nextStore = {
    ...store,
    items: updatedItems,
    transactions: [tx, ...store.transactions],
  };
  saveStore(nextStore);
  return nextStore;
}

/**
 * Records direct daily usage or waste against available stock.
 */
export function recordDirectMovement(
  store: InventoryStore,
  params: {
    itemId: string;
    type: 'DAILY_USAGE' | 'WASTE';
    quantity: number;
    date?: string;
    note?: string;
    recordedBy?: string;
  }
): InventoryStore {
  const qty = Number(params.quantity);
  if (!qty || qty <= 0) return store;

  const date = params.date || getTodayISO();
  const recordedBy = params.recordedBy?.trim() || 'Admin';
  let targetItem: InventoryItem | undefined;

  const updatedItems = store.items.map((item) => {
    if (item.id !== params.itemId) return item;
    const nextStock = Math.max(0, Number((item.availableStock - qty).toFixed(2)));
    const nextItem: InventoryItem = {
      ...item,
      availableStock: nextStock,
    };
    targetItem = nextItem;
    return nextItem;
  });

  if (!targetItem) return store;

  const tx: StockTransaction = {
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date,
    timestamp: new Date().toISOString(),
    itemId: targetItem.id,
    itemName: targetItem.name,
    category: targetItem.category,
    unit: targetItem.unit,
    type: params.type,
    quantity: qty,
    unitCost: targetItem.unitCost ?? 0,
    note: params.note?.trim() || (params.type === 'WASTE' ? 'Logged waste' : 'Daily usage'),
    recordedBy,
  };

  const nextStore = {
    ...store,
    items: updatedItems,
    transactions: [tx, ...store.transactions],
  };
  saveStore(nextStore);
  return nextStore;
}

/**
 * Creates a requisition request (including optional initial waste) on a given date.
 */
export function createRequisition(
  store: InventoryStore,
  params: {
    itemId: string;
    qtyRequested: number;
    qtyWaste?: number;
    date?: string;
    requestedBy?: string;
    notes?: string;
  }
): InventoryStore {
  const qtyReq = Number(params.qtyRequested) || 0;
  const qtyWaste = Math.max(0, Number(params.qtyWaste) || 0);
  if (qtyReq <= 0 && qtyWaste <= 0) return store;

  const item = store.items.find((i) => i.id === params.itemId);
  if (!item) return store;

  const date = params.date || getTodayISO();
  const dayOfWeek: DayOfWeek = getDayNameFromDate(date);

  const entry: RequisitionEntry = {
    id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date,
    dayOfWeek,
    itemId: item.id,
    itemName: item.name,
    category: item.category,
    unit: item.unit,
    qtyRequested: qtyReq,
    qtyIssued: 0,
    qtyUsed: 0,
    qtyWaste,
    status: 'REQUESTED',
    requestedBy: params.requestedBy?.trim() || 'Administrator',
    notes: params.notes?.trim() || '',
  };

  const nextStore = {
    ...store,
    requisitions: [entry, ...store.requisitions],
  };
  saveStore(nextStore);
  return nextStore;
}

/**
 * Updates how a requisition was ISSUED, USED, and WASTED.
 * Automatically adjusts availableStock when additional quantity is issued.
 */
export function updateRequisitionFulfillment(
  store: InventoryStore,
  params: {
    requisitionId: string;
    qtyIssued: number;
    qtyUsed: number;
    qtyWaste: number;
    issuedBy?: string;
    notes?: string;
  }
): InventoryStore {
  const target = store.requisitions.find((r) => r.id === params.requisitionId);
  if (!target) return store;

  const nextIssued = Math.max(0, Number(params.qtyIssued) || 0);
  const nextUsed = Math.max(0, Number(params.qtyUsed) || 0);
  const nextWaste = Math.max(0, Number(params.qtyWaste) || 0);
  const issuedDelta = Number((nextIssued - target.qtyIssued).toFixed(2));

  let updatedItems = store.items;
  const nextTransactions = [...store.transactions];

  if (issuedDelta !== 0) {
    updatedItems = store.items.map((item) => {
      if (item.id !== target.itemId) return item;
      const adjusted = Math.max(0, Number((item.availableStock - issuedDelta).toFixed(2)));
      return { ...item, availableStock: adjusted };
    });

    const itemObj = store.items.find((i) => i.id === target.itemId);
    nextTransactions.unshift({
      id: `tx-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: target.date,
      timestamp: new Date().toISOString(),
      itemId: target.itemId,
      itemName: target.itemName,
      category: target.category,
      unit: target.unit,
      type: issuedDelta > 0 ? 'DAILY_USAGE' : 'ADD_PURCHASE',
      quantity: Math.abs(issuedDelta),
      unitCost: itemObj?.unitCost ?? 0,
      note:
        issuedDelta > 0
          ? `Issued for requisition (${target.dayOfWeek})`
          : `Returned/adjusted requisition (${target.dayOfWeek})`,
      recordedBy: params.issuedBy?.trim() || 'Store / Admin',
    });
  }

  const hasOutcome = nextUsed > 0 || nextWaste > 0;
  const updatedReqs = store.requisitions.map((r) => {
    if (r.id !== params.requisitionId) return r;
    return {
      ...r,
      qtyIssued: nextIssued,
      qtyUsed: nextUsed,
      qtyWaste: nextWaste,
      issuedBy: params.issuedBy?.trim() || r.issuedBy || 'Store / Admin',
      notes: params.notes !== undefined ? params.notes : r.notes,
      status: hasOutcome ? 'COMPLETED' : nextIssued > 0 ? 'ISSUED' : 'REQUESTED',
    } as RequisitionEntry;
  });

  const nextStore: InventoryStore = {
    items: updatedItems,
    transactions: nextTransactions,
    requisitions: updatedReqs,
  };
  saveStore(nextStore);
  return nextStore;
}

export type ReportPeriod = 'daily' | 'weekly' | 'monthly';

export function isDateInPeriod(dateStr: string, anchorDateStr: string, period: ReportPeriod): boolean {
  if (!dateStr) return false;
  if (period === 'daily') {
    return dateStr === anchorDateStr;
  }
  if (period === 'monthly') {
    return dateStr.slice(0, 7) === anchorDateStr.slice(0, 7);
  }
  // Weekly: Sunday to Saturday containing anchorDate
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const startOfWeek = new Date(anchor);
  startOfWeek.setDate(anchor.getDate() - anchor.getDay());
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);

  const [ty, tm, td] = dateStr.split('-').map(Number);
  const target = new Date(ty, tm - 1, td);
  return target >= startOfWeek && target <= endOfWeek;
}

export interface PeriodItemSummary {
  itemId: string;
  itemName: string;
  category: InventoryCategory;
  unit: string;
  currentAvailable: number;
  addedQty: number;
  directUsedQty: number;
  directWasteQty: number;
  reqRequestedQty: number;
  reqIssuedQty: number;
  reqUsedQty: number;
  reqWasteQty: number;
  totalUsedAndWaste: number;
}

export function buildPeriodReport(
  store: InventoryStore,
  anchorDate: string,
  period: ReportPeriod
): PeriodItemSummary[] {
  const map = new Map<string, PeriodItemSummary>();

  for (const item of store.items) {
    map.set(item.id, {
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      unit: item.unit,
      currentAvailable: item.availableStock,
      addedQty: 0,
      directUsedQty: 0,
      directWasteQty: 0,
      reqRequestedQty: 0,
      reqIssuedQty: 0,
      reqUsedQty: 0,
      reqWasteQty: 0,
      totalUsedAndWaste: 0,
    });
  }

  for (const tx of store.transactions) {
    if (!isDateInPeriod(tx.date, anchorDate, period)) continue;
    const row = map.get(tx.itemId);
    if (!row) continue;
    if (tx.type === 'ADD_PURCHASE') row.addedQty += tx.quantity;
    if (tx.type === 'DAILY_USAGE') row.directUsedQty += tx.quantity;
    if (tx.type === 'WASTE') row.directWasteQty += tx.quantity;
  }

  for (const req of store.requisitions) {
    if (!isDateInPeriod(req.date, anchorDate, period)) continue;
    const row = map.get(req.itemId);
    if (!row) continue;
    row.reqRequestedQty += req.qtyRequested;
    row.reqIssuedQty += req.qtyIssued;
    row.reqUsedQty += req.qtyUsed;
    row.reqWasteQty += req.qtyWaste;
  }

  return Array.from(map.values()).map((r) => ({
    ...r,
    totalUsedAndWaste: Number(
      (r.directUsedQty + r.directWasteQty + r.reqUsedQty + r.reqWasteQty).toFixed(2)
    ),
  }));
}