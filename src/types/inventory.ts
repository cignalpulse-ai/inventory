export type DayOfWeek =
  | 'Sunday'
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday';

export type InventoryCategory =
  | 'Meats & Seafood'
  | 'Chicken Products'
  | 'Breads & Wraps'
  | 'Dry Items'
  | 'Packaging'
  | 'Vegetables'
  | 'Drinks & Spirits'
  | 'Spices';

export interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  subtopic?: string;
  unit: string;
  unitCost?: number;
  availableStock: number;
  reorderLevel: number;
  scheduleDays: DayOfWeek[];
}

export type StockActionType = 'ADD_PURCHASE' | 'DAILY_USAGE' | 'WASTE' | 'ADJUSTMENT';

export interface StockTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string;
  itemId: string;
  itemName: string;
  category: InventoryCategory;
  unit: string;
  type: StockActionType;
  quantity: number;
  unitCost?: number;
  note?: string;
  recordedBy: string;
}

export type RequisitionStatus = 'REQUESTED' | 'ISSUED' | 'COMPLETED';

export interface RequisitionEntry {
  id: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: DayOfWeek;
  itemId: string;
  itemName: string;
  category: InventoryCategory;
  unit: string;
  qtyRequested: number;
  qtyIssued: number;
  qtyUsed: number;
  qtyWaste: number;
  status: RequisitionStatus;
  requestedBy: string;
  issuedBy?: string;
  notes?: string;
}