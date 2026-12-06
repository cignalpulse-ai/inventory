'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardPlus,
  AlertCircle,
  Plus,
  Trash2,
  FileDown,
  Send,
  CheckCircle2,
} from 'lucide-react';
import { InventoryItem } from '@/types/inventory';
import {
  DAYS_OF_WEEK,
  getDayNameFromDate,
  getTodayISO,
  SCHEDULE_RULES,
} from '@/lib/schedule';
import {
  generateAndSendRequisitionPdf,
  normalizeGhanaWhatsApp,
  RequisitionPdfLine,
} from '@/lib/requisitionPdf';

interface RequisitionFormProps {
  items: InventoryItem[];
  onCreateRequisition: (payload: {
    itemId: string;
    qtyRequested: number;
    qtyWaste?: number;
    date: string;
    requestedBy: string;
    notes: string;
  }) => void;
}

interface DraftLine extends RequisitionPdfLine {
  itemId: string;
}

const WA_NUMBER_STORAGE_KEY = 'uf_requisition_whatsapp_number_v1';

export function RequisitionForm({
  items,
  onCreateRequisition,
}: RequisitionFormProps) {
  const [date, setDate] = useState<string>('');
  const [allowOffSchedule, setAllowOffSchedule] = useState<boolean>(false);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [qtyRequested, setQtyRequested] = useState<string>('');
  const [qtyWaste, setQtyWaste] = useState<string>('');
  const [requestedBy, setRequestedBy] = useState<string>('Kitchen / Bar');
  const [notes, setNotes] = useState<string>('');
  const [whatsappNumber, setWhatsappNumber] = useState<string>('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    setDate((prev) => prev || getTodayISO());
    if (typeof window !== 'undefined') {
      const savedPhone = localStorage.getItem(WA_NUMBER_STORAGE_KEY);
      setWhatsappNumber(savedPhone || normalizeGhanaWhatsApp());
    }
  }, []);

  const effectiveDate = date || getTodayISO();
  const dayOfWeek = useMemo(() => getDayNameFromDate(effectiveDate), [effectiveDate]);
  const dayRule = SCHEDULE_RULES[dayOfWeek];
  const isScheduledDay = dayRule.categories.length > 0;

  const eligibleItems = useMemo(() => {
    if (allowOffSchedule) return items;
    if (!isScheduledDay) return [];
    return items.filter((item) => item.scheduleDays.includes(dayOfWeek));
  }, [items, allowOffSchedule, isScheduledDay, dayOfWeek]);

  useEffect(() => {
    if (eligibleItems.length > 0) {
      if (!eligibleItems.some((i) => i.id === selectedItemId)) {
        setSelectedItemId(eligibleItems[0].id);
      }
    } else {
      setSelectedItemId('');
    }
  }, [eligibleItems, selectedItemId]);

  const currentItem = items.find((i) => i.id === selectedItemId);

  const handleAddLine = () => {
    if (!currentItem) return;
    const reqNum = parseFloat(qtyRequested) || 0;
    const wasteNum = parseFloat(qtyWaste) || 0;
    if (reqNum <= 0 && wasteNum <= 0) return;

    setDraftLines((prev) => {
      const existingIndex = prev.findIndex((l) => l.itemId === currentItem.id);
      if (existingIndex >= 0) {
        const copy = [...prev];
        copy[existingIndex] = {
          ...copy[existingIndex],
          qtyRequested: Number((copy[existingIndex].qtyRequested + reqNum).toFixed(2)),
          qtyWaste: Number((copy[existingIndex].qtyWaste + wasteNum).toFixed(2)),
        };
        return copy;
      }
      return [
        ...prev,
        {
          itemId: currentItem.id,
          itemName: currentItem.name,
          category: currentItem.category,
          unit: currentItem.unit,
          availableStock: currentItem.availableStock,
          qtyRequested: reqNum,
          qtyWaste: wasteNum,
        },
      ];
    });

    setQtyRequested('');
    setQtyWaste('');
  };

  const handleRemoveLine = (itemId: string) => {
    setDraftLines((prev) => prev.filter((l) => l.itemId !== itemId));
  };

  const handleSubmitAndSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const linesToSubmit = [...draftLines];
    const pendingReq = parseFloat(qtyRequested) || 0;
    const pendingWaste = parseFloat(qtyWaste) || 0;

    if (currentItem && (pendingReq > 0 || pendingWaste > 0)) {
      linesToSubmit.push({
        itemId: currentItem.id,
        itemName: currentItem.name,
        category: currentItem.category,
        unit: currentItem.unit,
        availableStock: currentItem.availableStock,
        qtyRequested: pendingReq,
        qtyWaste: pendingWaste,
      });
    }

    if (linesToSubmit.length === 0) return;

    setSubmitting(true);
    setStatusMessage(null);

    const targetPhone = whatsappNumber.trim() || normalizeGhanaWhatsApp();

    if (typeof window !== 'undefined' && targetPhone) {
      localStorage.setItem(WA_NUMBER_STORAGE_KEY, targetPhone);
    }

    for (const line of linesToSubmit) {
      onCreateRequisition({
        itemId: line.itemId,
        qtyRequested: line.qtyRequested,
        qtyWaste: line.qtyWaste,
        date: effectiveDate,
        requestedBy: requestedBy || 'Kitchen / Bar',
        notes,
      });
    }

    await generateAndSendRequisitionPdf({
      date: effectiveDate,
      dayOfWeek,
      requestedBy: requestedBy || 'Kitchen / Bar',
      notes,
      whatsappNumber: targetPhone,
      items: linesToSubmit,
    });

    setSubmitting(false);
    setDraftLines([]);
    setQtyRequested('');
    setQtyWaste('');
    setNotes('');
    setStatusMessage('Requisition saved, PDF generated, and WhatsApp launched.');
  };

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-col gap-3 border-b border-stone-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <ClipboardPlus className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">
              New Requisition Slip (PDF &rarr; WhatsApp)
            </h2>
            <p className="text-xs text-stone-500">
              {dayOfWeek}: <strong className="text-stone-700">{dayRule.label}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {DAYS_OF_WEEK.filter((d) => SCHEDULE_RULES[d].categories.length > 0).map(
            (d) => (
              <span
                key={d}
                className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  d === dayOfWeek
                    ? 'bg-amber-600 text-white'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                {d.slice(0, 3)}: {SCHEDULE_RULES[d].label}
              </span>
            )
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{statusMessage}</span>
        </div>
      )}

      {!isScheduledDay && !allowOffSchedule ? (
        <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">
                {dayOfWeek} is not a scheduled requisition day.
              </p>
              <p className="text-xs text-amber-800">
                Requisitions run Sun (Dry/Packaging), Mon &amp; Thu (Meat/Chicken), and Tue &amp; Fri (Vegetables/Drinks/Spirits).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAllowOffSchedule(true)}
            className="w-full shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 sm:w-auto sm:py-1.5"
          >
            Allow Off-Schedule Request
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmitAndSendWhatsApp} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Requisition Date ({dayOfWeek})
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                WhatsApp Number (From .env)
              </label>
              <input
                type="tel"
                placeholder="233XXXXXXXXX"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Requested By
              </label>
              <input
                type="text"
                value={requestedBy}
                onChange={(e) => setRequestedBy(e.target.value)}
                placeholder="e.g. Kitchen / Bar Supervisor"
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Select Item ({eligibleItems.length} eligible)
              </label>
              <select
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
              >
                {eligibleItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.category}) — Avail: {item.availableStock}{' '}
                    {item.unit}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:col-span-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                  Qty Req ({currentItem?.unit || 'unit'})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="0"
                  value={qtyRequested}
                  onChange={(e) => setQtyRequested(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-rose-700">
                  Waste ({currentItem?.unit || 'unit'})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="0"
                  value={qtyWaste}
                  onChange={(e) => setQtyWaste(e.target.value)}
                  className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-rose-500 focus:outline-hidden sm:py-2"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <button
                type="button"
                onClick={handleAddLine}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-100 sm:py-2"
              >
                <Plus className="h-4 w-4" />
                Add Item to Slip
              </button>
            </div>
          </div>

          {draftLines.length > 0 && (
            <>
              {/* Mobile Draft Cards (< md) */}
              <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white md:hidden">
                {draftLines.map((line) => (
                  <div key={line.itemId} className="space-y-2 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-stone-900">
                          {line.itemName}
                        </div>
                        <div className="text-stone-500">
                          {line.category} • Avail: {line.availableStock} {line.unit}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.itemId)}
                        className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-stone-50 px-2.5 py-2">
                      <span className="font-semibold text-stone-900">
                        Req: {line.qtyRequested} {line.unit}
                      </span>
                      <span className="font-semibold text-rose-700">
                        Waste: {line.qtyWaste} {line.unit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Draft Table (>= md) */}
              <div className="hidden overflow-x-auto rounded-xl border border-stone-200 md:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-100 font-semibold uppercase text-stone-600">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Avail. Stock</th>
                      <th className="px-3 py-2 text-right">Qty Requested</th>
                      <th className="px-3 py-2 text-right text-rose-700">Waste</th>
                      <th className="px-3 py-2 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 bg-white">
                    {draftLines.map((line) => (
                      <tr key={line.itemId}>
                        <td className="px-3 py-2 font-medium text-stone-900">
                          {line.itemName}
                        </td>
                        <td className="px-3 py-2 text-stone-500">{line.category}</td>
                        <td className="px-3 py-2 text-right text-stone-600">
                          {line.availableStock} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-stone-900">
                          {line.qtyRequested} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-rose-700">
                          {line.qtyWaste} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.itemId)}
                            className="text-stone-400 hover:text-rose-600"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4 inline" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
              Notes / Remarks
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Weekend grill prep & service"
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden sm:py-2"
            />
          </div>

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-stone-600">
              <input
                type="checkbox"
                checked={allowOffSchedule}
                onChange={(e) => setAllowOffSchedule(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-amber-600 focus:ring-amber-500"
              />
              <span>Show all items (emergency / off-schedule override)</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60 sm:w-auto"
            >
              <FileDown className="h-4 w-4 shrink-0" />
              <Send className="h-4 w-4 shrink-0" />
              <span>{submitting ? 'Sending...' : 'Generate PDF & Send to WhatsApp'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}