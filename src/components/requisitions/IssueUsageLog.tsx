'use client';

import React, { useState } from 'react';
import { Check, Filter } from 'lucide-react';
import { DayOfWeek, RequisitionEntry } from '@/types/inventory';
import { DAYS_OF_WEEK } from '@/lib/schedule';

interface IssueUsageLogProps {
  requisitions: RequisitionEntry[];
  onSaveFulfillment: (payload: {
    requisitionId: string;
    qtyIssued: number;
    qtyUsed: number;
    qtyWaste: number;
    issuedBy: string;
  }) => void;
}

interface RowDraft {
  qtyIssued: string;
  qtyUsed: string;
  qtyWaste: string;
}

export function IssueUsageLog({
  requisitions,
  onSaveFulfillment,
}: IssueUsageLogProps) {
  const [dayFilter, setDayFilter] = useState<'All' | DayOfWeek>('All');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'REQUESTED' | 'ISSUED' | 'COMPLETED'>('ALL');
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savedRowId, setSavedRowId] = useState<string | null>(null);

  const filtered = requisitions.filter((r) => {
    const matchDay = dayFilter === 'All' || r.dayOfWeek === dayFilter;
    const matchStatus = statusFilter === 'ALL' || r.status === statusFilter;
    return matchDay && matchStatus;
  });

  const getDraft = (r: RequisitionEntry): RowDraft => {
    return (
      drafts[r.id] || {
        qtyIssued: String(r.qtyIssued || r.qtyRequested),
        qtyUsed: String(r.qtyUsed || ''),
        qtyWaste: String(r.qtyWaste || ''),
      }
    );
  };

  const updateDraft = (id: string, r: RequisitionEntry, patch: Partial<RowDraft>) => {
    const current = getDraft(r);
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...current, ...patch },
    }));
  };

  const handleSaveRow = (r: RequisitionEntry) => {
    const d = getDraft(r);
    const qtyIssued = parseFloat(d.qtyIssued) || 0;
    const qtyUsed = parseFloat(d.qtyUsed) || 0;
    const qtyWaste = parseFloat(d.qtyWaste) || 0;

    onSaveFulfillment({
      requisitionId: r.id,
      qtyIssued,
      qtyUsed,
      qtyWaste,
      issuedBy: 'Store / Admin',
    });

    setSavedRowId(r.id);
    setTimeout(() => setSavedRowId(null), 1800);
  };

  return (
    <div className="rounded-2xl border border-stone-200 bg-white shadow-xs">
      <div className="flex flex-col gap-3 border-b border-stone-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-stone-900">
            Requisition Fulfillment: Issued &amp; Used Log
          </h2>
          <p className="text-xs text-stone-500">
            Enter <strong>Qty Issued</strong> to deduct from available stock, then log how much was <strong>Used</strong> or <strong>Wasted</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs text-stone-500">
            <Filter className="h-3.5 w-3.5" />
          </div>
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value as 'All' | DayOfWeek)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700"
          >
            <option value="All">All Days</option>
            {DAYS_OF_WEEK.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'ALL' | 'REQUESTED' | 'ISSUED' | 'COMPLETED'
              )
            }
            className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="REQUESTED">Requested</option>
            <option value="ISSUED">Issued</option>
            <option value="COMPLETED">Completed (Used Logged)</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold uppercase tracking-wider text-stone-500">
            <tr>
              <th className="px-4 py-3">Date / Day</th>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3 text-right">Requested</th>
              <th className="px-4 py-3">Qty Issued</th>
              <th className="px-4 py-3">Qty Used</th>
              <th className="px-4 py-3">Qty Waste</th>
              <th className="px-4 py-3 text-right">Remaining Issued</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {filtered.map((r) => {
              const d = getDraft(r);
              const issuedVal = parseFloat(d.qtyIssued) || 0;
              const usedVal = parseFloat(d.qtyUsed) || 0;
              const wasteVal = parseFloat(d.qtyWaste) || 0;
              const variance = Number((issuedVal - usedVal - wasteVal).toFixed(2));

              return (
                <tr key={r.id} className="hover:bg-stone-50/70">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-medium text-stone-900">{r.date}</div>
                    <div className="text-xs text-amber-700">{r.dayOfWeek}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-stone-900">{r.itemName}</div>
                    <div className="text-xs text-stone-400">
                      {r.category} • By {r.requestedBy}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-stone-800 whitespace-nowrap">
                    {r.qtyRequested} {r.unit}
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={d.qtyIssued}
                      onChange={(e) =>
                        updateDraft(r.id, r, { qtyIssued: e.target.value })
                      }
                      className="w-20 rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-900 focus:border-amber-500 focus:outline-hidden"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={d.qtyUsed}
                      onChange={(e) =>
                        updateDraft(r.id, r, { qtyUsed: e.target.value })
                      }
                      className="w-20 rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-900 focus:border-amber-500 focus:outline-hidden"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={d.qtyWaste}
                      onChange={(e) =>
                        updateDraft(r.id, r, { qtyWaste: e.target.value })
                      }
                      className="w-20 rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-900 focus:border-amber-500 focus:outline-hidden"
                    />
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                    <span
                      className={
                        variance < 0
                          ? 'text-red-600'
                          : variance > 0
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }
                    >
                      {variance} {r.unit}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        r.status === 'COMPLETED'
                          ? 'bg-emerald-100 text-emerald-700'
                          : r.status === 'ISSUED'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSaveRow(r)}
                      className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {savedRowId === r.id ? 'Saved' : 'Update'}
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-stone-500">
                  No requisitions logged yet. Submit one above to track Requested &rarr; Issued &rarr; Used.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}