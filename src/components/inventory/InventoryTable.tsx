'use client';

import React, { useMemo, useState } from 'react';
import { Plus, MinusCircle, Search, Calendar, Layers } from 'lucide-react';
import { DayOfWeek, InventoryCategory, InventoryItem } from '@/types/inventory';
import { DAYS_OF_WEEK, SCHEDULE_RULES } from '@/lib/schedule';

interface InventoryTableProps {
  items: InventoryItem[];
  isAdmin?: boolean;
  onOpenAddStock: (itemId: string) => void;
  onQuickSubtract: (item: InventoryItem, type: 'DAILY_USAGE' | 'WASTE', qty: number) => void;
}

const CATEGORIES: Array<'All' | InventoryCategory> = [
  'All',
  'Meats & Seafood',
  'Chicken Products',
  'Breads & Wraps',
  'Dry Items',
  'Packaging',
  'Vegetables',
  'Drinks & Spirits',
  'Spices',
];

export function InventoryTable({
  items,
  isAdmin = false,
  onOpenAddStock,
  onQuickSubtract,
}: InventoryTableProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | InventoryCategory>('All');
  const [subtopic, setSubtopic] = useState<string>('All');
  const [scheduleDay, setScheduleDay] = useState<'All' | DayOfWeek>('All');
  const [subtractInputs, setSubtractInputs] = useState<Record<string, string>>({});

  const availableSubtopics = useMemo(() => {
    const base =
      category === 'All'
        ? items
        : items.filter((item) => item.category === category);
    const set = new Set<string>();
    for (const item of base) {
      set.add(item.subtopic?.trim() || 'General');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items, category]);

  const handleCategoryChange = (nextCat: 'All' | InventoryCategory) => {
    setCategory(nextCat);
    setSubtopic('All');
  };

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const itemSub = item.subtopic?.trim() || 'General';
      const matchesSearch =
        item.name.toLowerCase().includes(search.toLowerCase()) ||
        item.category.toLowerCase().includes(search.toLowerCase()) ||
        itemSub.toLowerCase().includes(search.toLowerCase());
      const matchesCat = category === 'All' || item.category === category;
      const matchesSub = subtopic === 'All' || itemSub === subtopic;
      const matchesDay =
        scheduleDay === 'All' || item.scheduleDays.includes(scheduleDay);
      return matchesSearch && matchesCat && matchesSub && matchesDay;
    });
  }, [items, search, category, subtopic, scheduleDay]);

  const groupedBySubtopic = useMemo(() => {
    const groups = new Map<string, InventoryItem[]>();
    for (const item of filtered) {
      const label = item.subtopic?.trim() || 'General';
      const existing = groups.get(label) || [];
      existing.push(item);
      groups.set(label, existing);
    }
    return Array.from(groups.entries());
  }, [filtered]);

  const handleApplySubtract = (item: InventoryItem, type: 'DAILY_USAGE' | 'WASTE') => {
    const raw = subtractInputs[item.id];
    const qty = parseFloat(raw || '0');
    if (!qty || qty <= 0) return;
    onQuickSubtract(item, type, qty);
    setSubtractInputs((prev) => ({ ...prev, [item.id]: '' }));
  };

  const columnCount = isAdmin ? 6 : 5;

  return (
    <div className="rounded-2xl border border-stone-200 bg-white shadow-xs">
      {/* Search & Filters */}
      <div className="flex flex-col gap-3 border-b border-stone-100 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            placeholder="Search item, subtopic (Patty, Shawarma), or category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-stone-300 py-2.5 pr-3 pl-9 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-center">
          <select
            value={category}
            onChange={(e) =>
              handleCategoryChange(e.target.value as 'All' | InventoryCategory)
            }
            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-medium text-stone-700 focus:border-amber-500 focus:outline-hidden sm:text-sm lg:w-auto"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            value={subtopic}
            onChange={(e) => setSubtopic(e.target.value)}
            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-medium text-stone-700 focus:border-amber-500 focus:outline-hidden sm:text-sm lg:w-auto"
          >
            <option value="All">All Subtopics</option>
            {availableSubtopics.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            value={scheduleDay}
            onChange={(e) => setScheduleDay(e.target.value as 'All' | DayOfWeek)}
            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-medium text-stone-700 focus:border-amber-500 focus:outline-hidden sm:text-sm lg:w-auto"
          >
            <option value="All">All Request Days</option>
            {DAYS_OF_WEEK.filter((d) => SCHEDULE_RULES[d].categories.length > 0).map(
              (day) => (
                <option key={day} value={day}>
                  {day} ({SCHEDULE_RULES[day].label})
                </option>
              )
            )}
          </select>
        </div>
      </div>

      {/* Mobile Card View (< md) */}
      <div className="divide-y divide-stone-200 md:hidden">
        {groupedBySubtopic.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-stone-500">
            No inventory items match your filter.
          </div>
        ) : (
          groupedBySubtopic.map(([groupName, groupItems]) => (
            <div key={groupName}>
              <div className="flex items-center justify-between bg-amber-50/80 px-4 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-900">
                  <Layers className="h-3.5 w-3.5 text-amber-700" />
                  {groupName}
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  {groupItems.length} {groupItems.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="divide-y divide-stone-100">
                {groupItems.map((item) => {
                  const isOut = item.availableStock <= 0;
                  const isLow = !isOut && item.availableStock <= item.reorderLevel;

                  return (
                    <div key={item.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-stone-900">
                            {item.name}
                          </div>
                          <div className="mt-0.5 text-xs text-stone-500">
                            {item.category} • Unit: {item.unit}
                          </div>
                        </div>

                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${
                            isOut
                              ? 'bg-red-100 text-red-700'
                              : isLow
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {item.availableStock} {item.unit}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                          <Calendar className="h-3 w-3 shrink-0" />
                          <span>{item.scheduleDays.join(', ')}</span>
                        </div>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onOpenAddStock(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Stock
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-12 gap-2 pt-0.5">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          placeholder="Qty"
                          value={subtractInputs[item.id] || ''}
                          onChange={(e) =>
                            setSubtractInputs((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="col-span-4 rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplySubtract(item, 'DAILY_USAGE')}
                          className="col-span-4 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-100"
                        >
                          Used
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplySubtract(item, 'WASTE')}
                          className="col-span-4 inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <MinusCircle className="h-3.5 w-3.5" />
                          Waste
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table View (>= md) */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold uppercase tracking-wider text-stone-500">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Request Day</th>
              <th className="px-4 py-3 text-right">Available</th>
              {isAdmin && <th className="px-4 py-3 text-center">Add Stock</th>}
              <th className="px-4 py-3">Quick Used / Waste</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {groupedBySubtopic.map(([groupName, groupItems]) => (
              <React.Fragment key={groupName}>
                <tr className="bg-amber-50/60">
                  <td colSpan={columnCount} className="px-4 py-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-900">
                        <Layers className="h-3.5 w-3.5 text-amber-700" />
                        {groupName}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        {groupItems.length} {groupItems.length === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                  </td>
                </tr>

                {groupItems.map((item) => {
                  const isOut = item.availableStock <= 0;
                  const isLow = !isOut && item.availableStock <= item.reorderLevel;

                  return (
                    <tr key={item.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3 font-medium text-stone-900">
                        <div>{item.name}</div>
                        <div className="text-xs text-stone-400">Unit: {item.unit}</div>
                      </td>
                      <td className="px-4 py-3 text-stone-600">{item.category}</td>
                      <td className="px-4 py-3">
                        <div className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium whitespace-nowrap text-amber-800">
                          <Calendar className="h-3 w-3" />
                          {item.scheduleDays.join(', ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            isOut
                              ? 'bg-red-100 text-red-700'
                              : isLow
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {item.availableStock} {item.unit}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenAddStock(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            placeholder="Qty"
                            value={subtractInputs[item.id] || ''}
                            onChange={(e) =>
                              setSubtractInputs((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="w-16 rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-900 focus:border-amber-500 focus:outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => handleApplySubtract(item, 'DAILY_USAGE')}
                            className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                            title="Record Used"
                          >
                            Used
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplySubtract(item, 'WASTE')}
                            className="inline-flex items-center gap-0.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            title="Record Waste"
                          >
                            <MinusCircle className="h-3 w-3" />
                            Waste
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}

            {groupedBySubtopic.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="px-4 py-8 text-center text-sm text-stone-500">
                  No inventory items match your filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}