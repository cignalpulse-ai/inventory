'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRequireAdmin } from '@/hooks/useRequireAdmin';
import { buildPeriodReport, InventoryStore, ReportPeriod } from '@/lib/storage';
import { getTodayISO } from '@/lib/schedule';
import { PeriodSummaryTable } from '@/components/reports/PeriodSummaryTable';

export default function ReportsPage() {
  const { checking, isAdmin } = useRequireAdmin();
  const [store, setStore] = useState<InventoryStore>({
    items: [],
    transactions: [],
    requisitions: [],
  });
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [anchorDate, setAnchorDate] = useState<string>('');

  useEffect(() => {
    setAnchorDate((prev) => prev || getTodayISO());
  }, []);

  const loadAdminStore = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/store', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setStore({
        items: data.items || [],
        transactions: data.transactions || [],
        requisitions: data.requisitions || [],
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadAdminStore();
    }
  }, [isAdmin, loadAdminStore]);

  const reportRows = useMemo(
    () => (anchorDate ? buildPeriodReport(store, anchorDate, period) : []),
    [store, anchorDate, period]
  );

  const periodOptions: Array<{ key: ReportPeriod; label: string }> = [
    { key: 'daily', label: 'Daily Summary' },
    { key: 'weekly', label: 'Weekly Summary (Sun–Sat)' },
    { key: 'monthly', label: 'Monthly Summary' },
  ];

  if (checking || !isAdmin) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
        Verifying admin access...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Daily, Weekly &amp; Monthly Reports
          </h1>
          <p className="text-sm text-stone-500">
            Review stock additions, requisitions requested/issued, actual usage, waste, and remaining balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1 shadow-2xs">
            {periodOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  period === opt.key
                    ? 'bg-amber-600 text-white'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-800"
          />
        </div>
      </div>

      {loading || !anchorDate ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Loading period report from Neon...
        </div>
      ) : (
        <PeriodSummaryTable
          rows={reportRows}
          period={period}
          anchorDate={anchorDate}
        />
      )}
    </div>
  );
}