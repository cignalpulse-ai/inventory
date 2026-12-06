import { DayOfWeek, InventoryCategory } from '@/types/inventory';

export const DAYS_OF_WEEK: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const SCHEDULE_RULES: Record<
  DayOfWeek,
  { label: string; categories: InventoryCategory[] }
> = {
  Sunday: {
    label: 'All Meat Products & Bread Products',
    categories: ['Meats & Seafood', 'Breads & Wraps'],
  },
  Monday: {
    label: 'Chicken Products',
    categories: ['Chicken Products'],
  },
  Tuesday: {
    label: 'Dry Items & Packaging',
    categories: ['Dry Items', 'Packaging'],
  },
  Wednesday: {
    label: 'Vegetables',
    categories: ['Vegetables'],
  },
  Thursday: {
    label: 'Drinks & Spirits and Spices',
    categories: ['Drinks & Spirits', 'Spices'],
  },
  Friday: {
    label: 'Chicken Products',
    categories: ['Chicken Products'],
  },
  Saturday: {
    label: 'No Scheduled Requisition (Emergency / Ad-hoc Only)',
    categories: [],
  },
};

export function getDayNameFromDate(dateStr: string): DayOfWeek {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return DAYS_OF_WEEK[dt.getDay()];
}

export function getTodayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60 * 1000);
  return local.toISOString().split('T')[0];
}