'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Layers,
  Mail,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { PeriodItemSummary, ReportPeriod } from '@/lib/storage';
import { InventoryCategory } from '@/types/inventory';

interface PeriodSummaryTableProps {
  rows: PeriodItemSummary[];
  period: ReportPeriod;
  anchorDate: string;
}

const COMPARTMENT_ORDER: InventoryCategory[] = [
  'Meats & Seafood',
  'Chicken Products',
  'Breads & Wraps',
  'Dry Items',
  'Packaging',
  'Vegetables',
  'Drinks & Spirits',
  'Spices',
];

export function PeriodSummaryTable({
  rows,
  period,
  anchorDate,
}: PeriodSummaryTableProps) {
  const [onlyActive, setOnlyActive] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [showAllPages, setShowAllPages] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const activityFiltered = useMemo(() => {
    if (!onlyActive) return rows;
    return rows.filter(
      (r) =>
        r.addedQty > 0 ||
        r.directUsedQty > 0 ||
        r.directWasteQty > 0 ||
        r.reqRequestedQty > 0 ||
        r.reqIssuedQty > 0 ||
        r.reqUsedQty > 0 ||
        r.reqWasteQty > 0
    );
  }, [rows, onlyActive]);

  // Group items into ordered compartment pages
  const compartmentPages = useMemo(() => {
    const grouped = new Map<string, PeriodItemSummary[]>();
    for (const r of activityFiltered) {
      const key = r.category || 'Other';
      const existing = grouped.get(key) || [];
      existing.push(r);
      grouped.set(key, existing);
    }

    const orderedKeys = [
      ...COMPARTMENT_ORDER.filter((cat) => grouped.has(cat)),
      ...Array.from(grouped.keys()).filter(
        (k) => !COMPARTMENT_ORDER.includes(k as InventoryCategory)
      ),
    ];

    return orderedKeys.map((compartment) => ({
      compartment,
      items: grouped.get(compartment) || [],
    }));
  }, [activityFiltered]);

  useEffect(() => {
    setPageIndex(0);
  }, [period, anchorDate, onlyActive]);

  const totalPages = compartmentPages.length;
  const safePageIndex = totalPages > 0 ? Math.min(pageIndex, totalPages - 1) : 0;
  const activeCompartment = compartmentPages[safePageIndex];

  const visiblePages = showAllPages
    ? compartmentPages
    : activeCompartment
    ? [activeCompartment]
    : [];

  // Rows currently on screen (either the single active compartment page or all pages)
  const visibleRows = useMemo(
    () => visiblePages.flatMap((p) => p.items),
    [visiblePages]
  );

  const totals = useMemo(() => {
    return visibleRows.reduce(
      (acc, r) => {
        acc.added += r.addedQty;
        acc.reqRequested += r.reqRequestedQty;
        acc.reqIssued += r.reqIssuedQty;
        acc.used += r.directUsedQty + r.reqUsedQty;
        acc.waste += r.directWasteQty + r.reqWasteQty;
        acc.totalUsedAndWaste += r.totalUsedAndWaste;
        return acc;
      },
      {
        added: 0,
        reqRequested: 0,
        reqIssued: 0,
        used: 0,
        waste: 0,
        totalUsedAndWaste: 0,
      }
    );
  }, [visibleRows]);

  const buildCsvString = () => {
    const headers = [
      'Compartment',
      'Item',
      'Unit',
      'Added (+)',
      'Req Requested',
      'Req Issued',
      'Total Used',
      'Total Waste',
      'Total Used + Waste',
      'Current Available',
    ];

    const lines = [
      headers.join(','),
      ...visibleRows.map((r) => {
        const totalUsed = Number((r.directUsedQty + r.reqUsedQty).toFixed(2));
        const totalWaste = Number((r.directWasteQty + r.reqWasteQty).toFixed(2));
        return [
          `"${r.category}"`,
          `"${r.itemName.replace(/"/g, '""')}"`,
          `"${r.unit}"`,
          r.addedQty,
          r.reqRequestedQty,
          r.reqIssuedQty,
          totalUsed,
          totalWaste,
          r.totalUsedAndWaste,
          r.currentAvailable,
        ].join(',');
      }),
    ];

    return lines.join('\n');
  };

  const getExportSlug = () =>
    showAllPages
      ? 'all-compartments'
      : (activeCompartment?.compartment || 'compartment')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-');

  const handleExportCsv = () => {
    const csvContent = buildCsvString();
    const slug = getExportSlug();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `urban-flames-${period}-${slug}-${anchorDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSendReportEmail = async () => {
    if (sendingEmail || visibleRows.length === 0) return;

    setSendingEmail(true);
    setEmailStatus(null);

    const scopeLabel = showAllPages
      ? 'All Compartments'
      : activeCompartment?.compartment || 'Compartment';
    const slug = getExportSlug();
    const fileName = `urban-flames-${period}-${slug}-${anchorDate}.csv`;
    const csvContent = buildCsvString();
    const csvBase64 =
      typeof window !== 'undefined'
        ? window.btoa(unescape(encodeURIComponent(csvContent)))
        : '';

    const itemLines = visibleRows
      .filter(
        (r) =>
          r.addedQty > 0 ||
          r.reqRequestedQty > 0 ||
          r.reqIssuedQty > 0 ||
          r.directUsedQty + r.reqUsedQty > 0 ||
          r.directWasteQty + r.reqWasteQty > 0
      )
      .map((r) => {
        const usedTotal = Number((r.directUsedQty + r.reqUsedQty).toFixed(2));
        const wasteTotal = Number((r.directWasteQty + r.reqWasteQty).toFixed(2));
        return `- [${r.category}] ${r.itemName}: Added +${r.addedQty} ${r.unit} | Req ${r.reqRequestedQty}/${r.reqIssuedQty} | Used ${usedTotal} | Waste ${wasteTotal} | Avail ${r.currentAvailable} ${r.unit}`;
      });

    const message = [
      `URBAN FLAMES — ${period.toUpperCase()} INVENTORY REPORT (${anchorDate})`,
      `Scope: ${scopeLabel} (${visibleRows.length} items)`,
      '',
      `Stock Added: +${totals.added.toFixed(2)}`,
      `Req Requested / Issued: ${totals.reqRequested.toFixed(1)} / ${totals.reqIssued.toFixed(1)}`,
      `Total Used: ${totals.used.toFixed(2)}`,
      `Total Waste: ${totals.waste.toFixed(2)}`,
      '',
      itemLines.length > 0
        ? 'Active Movements:\n' + itemLines.join('\n')
        : 'No stock movements recorded in this scope for this period.',
      '',
      `Full breakdown attached as ${fileName}.`,
    ].join('\n');

    try {
      const res = await fetch('/api/submissions/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: `Urban Flames ${period.toUpperCase()} Report — ${scopeLabel} (${anchorDate})`,
          message,
          pdfBase64: csvBase64 || undefined,
          pdfFilename: fileName,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setEmailStatus({
          ok: true,
          text: `Report (${scopeLabel}) sent to ${data?.sentToCount ?? 3} email recipient(s).`,
        });
      } else {
        setEmailStatus({
          ok: false,
          text: data?.error || 'Failed to send report email.',
        });
      }
    } catch {
      setEmailStatus({
        ok: false,
        text: 'Network error while sending report email.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div className="space-y-4">
      {emailStatus && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-medium ${
            emailStatus.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {emailStatus.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{emailStatus.text}</span>
        </div>
      )}

      {/* Compartment Page Selector & Toolbar */}
      <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="text-sm font-bold whitespace-nowrap text-stone-900 capitalize">
              {period} Summary ({anchorDate})
            </span>
            {!showAllPages && activeCompartment && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-amber-900">
                Page {safePageIndex + 1} of {totalPages}: {activeCompartment.compartment}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 py-1 text-xs font-medium whitespace-nowrap text-stone-700">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-amber-600"
              />
              Only items with activity
            </label>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2.5">
              <button
                type="button"
                onClick={() => setShowAllPages((prev) => !prev)}
                className={`inline-flex items-center justify-center whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  showAllPages
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {showAllPages ? 'Single Page Mode' : 'Show All Pages'}
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Export CSV
              </button>
            </div>

            <button
              type="button"
              disabled={sendingEmail || visibleRows.length === 0}
              onClick={handleSendReportEmail}
              className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 sm:w-auto sm:py-2"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              {sendingEmail ? 'Sending...' : 'Send Report to Emails (3)'}
            </button>
          </div>
        </div>

        {/* Compartment Page Tabs + Prev/Next */}
        {totalPages > 0 && (
          <div className="flex flex-col gap-3 border-t border-stone-100 pt-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
              <span className="mr-1 inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap text-stone-500">
                <Layers className="h-3.5 w-3.5 text-amber-600" />
                Pages:
              </span>
              {compartmentPages.map((comp, idx) => {
                const isCurrent = !showAllPages && idx === safePageIndex;
                return (
                  <button
                    key={comp.compartment}
                    type="button"
                    onClick={() => {
                      setShowAllPages(false);
                      setPageIndex(idx);
                    }}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                      isCurrent
                        ? 'bg-stone-900 text-white shadow-2xs'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {idx + 1}. {comp.compartment} ({comp.items.length})
                  </button>
                );
              })}
            </div>

            {!showAllPages && totalPages > 1 && (
              <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                <button
                  type="button"
                  disabled={safePageIndex === 0}
                  onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="px-1 text-xs font-semibold whitespace-nowrap text-stone-600">
                  {safePageIndex + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePageIndex >= totalPages - 1}
                  onClick={() =>
                    setPageIndex((i) => Math.min(totalPages - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Period Totals Bar (Reflects Active Compartment Page or All Pages) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <p className="truncate text-[11px] sm:text-xs font-semibold uppercase text-stone-500">
            Added ({showAllPages ? 'All' : activeCompartment?.compartment || period})
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-emerald-700">
            +{totals.added.toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <p className="truncate text-[11px] sm:text-xs font-semibold uppercase text-stone-500">
            Req / Issued
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-stone-900">
            {totals.reqRequested.toFixed(1)} / {totals.reqIssued.toFixed(1)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <p className="truncate text-[11px] sm:text-xs font-semibold uppercase text-stone-500">
            Used ({period})
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-amber-700">
            {totals.used.toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <p className="truncate text-[11px] sm:text-xs font-semibold uppercase text-stone-500">
            Waste ({period})
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-rose-700">
            {totals.waste.toFixed(2)}
          </p>
        </div>
      </div>

      {/* Compartment Page Cards (Mobile) & Tables (Desktop) */}
      {visiblePages.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          No items match the selected filter for this period.
        </div>
      ) : (
        visiblePages.map((page) => {
          const pageNumber =
            compartmentPages.findIndex(
              (c) => c.compartment === page.compartment
            ) + 1;

          return (
            <div
              key={page.compartment}
              className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-amber-50/70 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-amber-600 px-2 py-0.5 text-[11px] font-bold uppercase whitespace-nowrap text-white">
                    Page {pageNumber} of {totalPages}
                  </span>
                  <h2 className="text-sm sm:text-base font-bold text-stone-900">
                    {page.compartment}
                  </h2>
                </div>
                <span className="text-xs font-semibold whitespace-nowrap text-stone-600">
                  {page.items.length} {page.items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {/* Mobile Card List (< md) */}
              <div className="divide-y divide-stone-100 md:hidden">
                {page.items.map((r) => {
                  const usedTotal = Number(
                    (r.directUsedQty + r.reqUsedQty).toFixed(2)
                  );
                  const wasteTotal = Number(
                    (r.directWasteQty + r.reqWasteQty).toFixed(2)
                  );

                  return (
                    <div key={r.itemId} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="font-semibold text-stone-900">
                          {r.itemName}
                        </div>
                        <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap text-stone-900">
                          Avail: {r.currentAvailable} {r.unit}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-stone-50 p-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500">Added:</span>
                          <span className="font-semibold text-emerald-700">
                            {r.addedQty > 0 ? `+${r.addedQty}` : '0'} {r.unit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500">Req / Iss:</span>
                          <span className="font-medium text-stone-800">
                            {r.reqRequestedQty} / {r.reqIssuedQty}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500">Used:</span>
                          <span className="font-semibold text-amber-800">
                            {usedTotal} {r.unit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500">Waste:</span>
                          <span className="font-semibold text-rose-700">
                            {wasteTotal} {r.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold uppercase tracking-wider text-stone-500">
                    <tr>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3 text-right">Added (+)</th>
                      <th className="px-4 py-3 text-right">Req Req.</th>
                      <th className="px-4 py-3 text-right">Req Issued</th>
                      <th className="px-4 py-3 text-right">Used</th>
                      <th className="px-4 py-3 text-right">Waste</th>
                      <th className="px-4 py-3 text-right">Available Now</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {page.items.map((r) => {
                      const usedTotal = Number(
                        (r.directUsedQty + r.reqUsedQty).toFixed(2)
                      );
                      const wasteTotal = Number(
                        (r.directWasteQty + r.reqWasteQty).toFixed(2)
                      );

                      return (
                        <tr key={r.itemId} className="hover:bg-stone-50/70">
                          <td className="px-4 py-3 font-medium text-stone-900">
                            {r.itemName}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                            {r.addedQty > 0 ? `+${r.addedQty}` : '0'} {r.unit}
                          </td>
                          <td className="px-4 py-3 text-right text-stone-700 whitespace-nowrap">
                            {r.reqRequestedQty} {r.unit}
                          </td>
                          <td className="px-4 py-3 text-right text-stone-700 whitespace-nowrap">
                            {r.reqIssuedQty} {r.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-amber-800 whitespace-nowrap">
                            {usedTotal} {r.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-rose-700 whitespace-nowrap">
                            {wasteTotal} {r.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-stone-900 whitespace-nowrap">
                            {r.currentAvailable} {r.unit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {!showAllPages && totalPages > 1 && (
                <div className="flex flex-col gap-2 border-t border-stone-100 bg-stone-50/70 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="grid grid-cols-2 gap-2 sm:contents">
                    <button
                      type="button"
                      disabled={safePageIndex === 0}
                      onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-3 py-2 sm:py-1.5 font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-40 sm:order-1"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev Compartment
                    </button>
                    <button
                      type="button"
                      disabled={safePageIndex >= totalPages - 1}
                      onClick={() =>
                        setPageIndex((i) => Math.min(totalPages - 1, i + 1))
                      }
                      className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-3 py-2 sm:py-1.5 font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-40 sm:order-3"
                    >
                      Next Compartment
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="text-center font-semibold whitespace-nowrap text-stone-600 sm:order-2">
                    Page {pageNumber} of {totalPages} ({page.compartment})
                  </span>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}