'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  startRegistration,
  startAuthentication,
} from '@simplewebauthn/browser';
import {
  Clock,
  UserCheck,
  LogOut,
  CalendarOff,
  CheckCircle2,
  AlertTriangle,
  Download,
  Upload,
  UserPlus,
  X,
  CalendarDays,
  RefreshCw,
  MapPin,
  ShieldAlert,
  UserX,
  Fingerprint,
  ScanFace,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
} from 'lucide-react';
import {
  AttendanceEntry,
  AttendanceStatus,
  calculateDistanceMeters,
  evaluatePunctuality,
  formatDisplayTime12,
  getDayLabel,
  getLocalDateISO,
  getLocalTime24,
  isSundayDate,
  ShiftType,
} from '@/lib/attendance';

type RotaDayValue = 'MORNING' | 'AFTERNOON' | 'SUNDAY' | 'BAR_1130' | 'DAY_OFF';

const STATUS_LABELS: Record<string, string> = {
  ON_TIME: 'ON TIME',
  LATE: 'LATE',
  ABSENT: 'ABSENT',
  DAY_OFF: 'DAY OFF',
  LEAVE: 'LEAVE',
  MATERNITY_LEAVE: 'MATERNITY LEAVE',
  SICK_WITH_EXCUSE: 'SICK (WITH EXCUSE DUTY)',
  SICK_WITHOUT_EXCUSE: 'SICK (WITHOUT EXCUSE DUTY)',
};

const REPORT_CODES = ['P', 'R', 'PL', 'ML', 'S', 'PN', 'A', 'AP', 'LO', 'T'] as const;
type ReportCode = (typeof REPORT_CODES)[number];

const EIGHT_HOURS_MINUTES = 8 * 60;

function parseTimeToMinutes(time24: string): number | null {
  if (!time24 || time24 === '--' || !time24.includes(':')) return null;
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function getElapsedMinutes(clockInTime: string, currentTime24: string): number {
  const inMins = parseTimeToMinutes(clockInTime);
  const nowMins = parseTimeToMinutes(currentTime24);
  if (inMins === null || nowMins === null) return 0;
  let diff = nowMins - inMins;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

function hasBarBoy1130Schedule(staffNameUpper: string, weekday: string): boolean {
  const clean = staffNameUpper.trim().toUpperCase();
  if (clean === 'EMMA') return true;
  if (clean === 'MUNIRU' && weekday === 'Tuesday') return true;
  return false;
}

function evaluateClockInWithBarRule(
  staffNameUpper: string,
  dateISO: string,
  effectiveShift: ShiftType,
  currentTime24: string
): {
  status: 'ON_TIME' | 'LATE';
  minutesLate: number;
  penaltyGhs: number;
  cutoffLabel: string;
} {
  const weekday = getDayLabel(dateISO);
  if (hasBarBoy1130Schedule(staffNameUpper, weekday)) {
    const cutoffMins = 11 * 60 + 30; // 11:30 AM
    const nowMins = parseTimeToMinutes(currentTime24);
    if (nowMins !== null && nowMins > cutoffMins) {
      const diff = nowMins - cutoffMins;
      return {
        status: 'LATE',
        minutesLate: diff,
        penaltyGhs: 20,
        cutoffLabel: '11:30 AM',
      };
    }
    return {
      status: 'ON_TIME',
      minutesLate: 0,
      penaltyGhs: 0,
      cutoffLabel: '11:30 AM',
    };
  }

  return evaluatePunctuality(dateISO, effectiveShift, currentTime24);
}

function getDaysInMonthList(monthStr: string): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(monthStr || '');
  if (!match) return [];
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const count = new Date(year, monthIdx + 1, 0).getDate();
  const dates: string[] = [];
  for (let d = 1; d <= count; d++) {
    dates.push(
      `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    );
  }
  return dates;
}

function getRotaSlotForDate(
  rotaRecord: StaffRotaRecord | undefined,
  staffNameUpper: string,
  dateISO: string
): RotaDayValue {
  const weekday = getDayLabel(dateISO);
  if (staffNameUpper === 'DESTINY') {
    return weekday === 'Friday'
      ? 'DAY_OFF'
      : DESTINY_STATIC_ROTA.schedule[weekday] || 'MORNING';
  }
  if (hasBarBoy1130Schedule(staffNameUpper, weekday)) {
    return 'BAR_1130';
  }
  const configured = rotaRecord?.schedule?.[weekday];
  if (configured) return configured;
  return isSundayDate(dateISO) ? 'SUNDAY' : 'MORNING';
}

function buildAutoEntryForMissingStaff(
  rotaRecord: StaffRotaRecord,
  dateISO: string
): AttendanceEntry {
  const staffUpper = rotaRecord.staffName.trim().toUpperCase();
  const weekday = getDayLabel(dateISO);
  const slot = getRotaSlotForDate(rotaRecord, staffUpper, dateISO);
  const isOff = slot === 'DAY_OFF';
  const shiftVal: ShiftType =
    slot === 'SUNDAY' || isSundayDate(dateISO)
      ? 'SUNDAY'
      : slot === 'AFTERNOON'
      ? 'AFTERNOON'
      : 'MORNING';

  return {
    id: `auto-${isOff ? 'off' : 'abs'}-${dateISO}-${staffUpper.replace(/\s+/g, '-')}`,
    date: dateISO,
    dayName: weekday,
    staffName: staffUpper,
    role: hasBarBoy1130Schedule(staffUpper, weekday)
      ? 'Bar / Drinks (11:30 AM)'
      : rotaRecord.role || 'Staff',
    shift: shiftVal,
    status: isOff ? 'DAY_OFF' : 'ABSENT',
    clockInTime: '--',
    clockOutTime: '--',
    minutesLate: 0,
    penaltyGhs: 0,
    notes: isOff
      ? 'Auto-marked DAY OFF per rota'
      : hasBarBoy1130Schedule(staffUpper, weekday)
      ? 'Auto-marked ABSENT (Bar Boy 11:30 AM cutoff, no clock-in)'
      : 'Auto-marked ABSENT (no clock-in)',
  };
}

function mapEntryToReportCode(
  entry: AttendanceEntry | undefined,
  dateISO: string,
  staffNameUpper: string,
  rotaRecord?: StaffRotaRecord
): ReportCode {
  const weekday = getDayLabel(dateISO);

  // Destiny is always static with Fridays as off days
  if (staffNameUpper === 'DESTINY' && weekday === 'Friday') {
    return 'R';
  }

  if (entry) {
    switch (entry.status) {
      case 'ON_TIME':
        return 'P';
      case 'LATE':
        return 'PN';
      case 'DAY_OFF':
        return 'R';
      case 'ABSENT':
        return 'A';
      case 'LEAVE':
        return 'PL';
      case 'MATERNITY_LEAVE':
        return 'ML';
      case 'SICK_WITH_EXCUSE':
        return 'AP';
      case 'SICK_WITHOUT_EXCUSE':
        return 'S';
      default:
        return 'P';
    }
  }

  if (rotaRecord?.schedule?.[weekday] === 'DAY_OFF') {
    return 'R';
  }

  return 'A';
}

interface StaffRotaRecord {
  id: string;
  staffName: string;
  role: string;
  schedule: Record<string, RotaDayValue>;
}

const WEEK_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const ROLES = [
  'Front / General',
  'Front Morning Shift',
  'Front Afternoon Shift',
  'Back Morning & Afternoon Shift',
  'Back Runners',
  'Bar / Drinks',
  'Kitchen / Grill',
];

const DESTINY_STATIC_ROTA: StaffRotaRecord = {
  id: 'staff-destiny',
  staffName: 'DESTINY',
  role: 'Administrator',
  schedule: {
    Sunday: 'SUNDAY',
    Monday: 'MORNING',
    Tuesday: 'MORNING',
    Wednesday: 'MORNING',
    Thursday: 'MORNING',
    Friday: 'DAY_OFF',
    Saturday: 'MORNING',
  },
};

// Rota staff including EMMA (Bar Boy 11:30 AM) and MUNIRU (Bar Boy 11:30 AM on Tuesdays)
const INITIAL_ROTA_STAFF: StaffRotaRecord[] = [
  {
    id: 'staff-emma',
    staffName: 'EMMA',
    role: 'Bar / Drinks',
    schedule: {
      Monday: 'BAR_1130',
      Tuesday: 'DAY_OFF',
      Wednesday: 'BAR_1130',
      Thursday: 'BAR_1130',
      Friday: 'BAR_1130',
      Saturday: 'BAR_1130',
      Sunday: 'BAR_1130',
    },
  },
  {
    id: 'staff-muniru',
    staffName: 'MUNIRU',
    role: 'Front Morning Shift',
    schedule: {
      Monday: 'MORNING',
      Tuesday: 'BAR_1130',
      Wednesday: 'DAY_OFF',
      Thursday: 'MORNING',
      Friday: 'MORNING',
      Saturday: 'AFTERNOON',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-mercy',
    staffName: 'MERCY',
    role: 'Front Morning Shift',
    schedule: {
      Monday: 'AFTERNOON',
      Tuesday: 'AFTERNOON',
      Wednesday: 'AFTERNOON',
      Thursday: 'AFTERNOON',
      Friday: 'AFTERNOON',
      Saturday: 'DAY_OFF',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-isaac',
    staffName: 'ISAAC',
    role: 'Front Afternoon Shift',
    schedule: {
      Monday: 'DAY_OFF',
      Tuesday: 'MORNING',
      Wednesday: 'MORNING',
      Thursday: 'MORNING',
      Friday: 'MORNING',
      Saturday: 'MORNING',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-francisca',
    staffName: 'FRANCISCA',
    role: 'Front Afternoon Shift',
    schedule: {
      Monday: 'AFTERNOON',
      Tuesday: 'AFTERNOON',
      Wednesday: 'AFTERNOON',
      Thursday: 'AFTERNOON',
      Friday: 'AFTERNOON',
      Saturday: 'AFTERNOON',
      Sunday: 'DAY_OFF',
    },
  },
  {
    id: 'staff-fadya',
    staffName: 'FADYA',
    role: 'Front Afternoon Shift',
    schedule: {
      Monday: 'MORNING',
      Tuesday: 'MORNING',
      Wednesday: 'MORNING',
      Thursday: 'AFTERNOON',
      Friday: 'AFTERNOON',
      Saturday: 'DAY_OFF',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-c-edmund',
    staffName: 'C.EDMUND',
    role: 'Back Morning & Afternoon Shift',
    schedule: {
      Monday: 'AFTERNOON',
      Tuesday: 'AFTERNOON',
      Wednesday: 'AFTERNOON',
      Thursday: 'DAY_OFF',
      Friday: 'MORNING',
      Saturday: 'AFTERNOON',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-c-godwin',
    staffName: 'C.GODWIN',
    role: 'Back Morning & Afternoon Shift',
    schedule: {
      Monday: 'AFTERNOON',
      Tuesday: 'AFTERNOON',
      Wednesday: 'DAY_OFF',
      Thursday: 'AFTERNOON',
      Friday: 'AFTERNOON',
      Saturday: 'AFTERNOON',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-rhoda',
    staffName: 'RHODA',
    role: 'Back Morning & Afternoon Shift',
    schedule: {
      Monday: 'MORNING',
      Tuesday: 'MORNING',
      Wednesday: 'MORNING',
      Thursday: 'MORNING',
      Friday: 'DAY_OFF',
      Saturday: 'MORNING',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-richlar',
    staffName: 'RICHLAR',
    role: 'Back Morning & Afternoon Shift',
    schedule: {
      Monday: 'MORNING',
      Tuesday: 'DAY_OFF',
      Wednesday: 'MORNING',
      Thursday: 'MORNING',
      Friday: 'MORNING',
      Saturday: 'MORNING',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-emefa',
    staffName: 'EMEFA',
    role: 'Back Morning & Afternoon Shift',
    schedule: {
      Monday: 'DAY_OFF',
      Tuesday: 'MORNING',
      Wednesday: 'AFTERNOON',
      Thursday: 'AFTERNOON',
      Friday: 'AFTERNOON',
      Saturday: 'AFTERNOON',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-paulina',
    staffName: 'PAULINA',
    role: 'Back Runners',
    schedule: {
      Monday: 'MORNING',
      Tuesday: 'MORNING',
      Wednesday: 'DAY_OFF',
      Thursday: 'MORNING',
      Friday: 'MORNING',
      Saturday: 'MORNING',
      Sunday: 'SUNDAY',
    },
  },
  {
    id: 'staff-hafsa',
    staffName: 'HAFSA',
    role: 'Back Runners',
    schedule: {
      Monday: 'AFTERNOON',
      Tuesday: 'DAY_OFF',
      Wednesday: 'AFTERNOON',
      Thursday: 'MORNING',
      Friday: 'MORNING',
      Saturday: 'MORNING',
      Sunday: 'SUNDAY',
    },
  },
];

function normalizeRotaToken(raw: string, isSunday = false): RotaDayValue {
  const val = (raw || '').trim().toUpperCase();
  if (val.includes('OFF') || val === 'DAY_OFF') return 'DAY_OFF';
  if (val === '11:30' || val === '1130' || val.includes('BAR')) return 'BAR_1130';
  if (isSunday || val === 'SUNDAY' || val === 'ST8') return 'SUNDAY';
  if (val === 'PM' || val.includes('AFTER')) return 'AFTERNOON';
  return 'MORNING';
}

interface GeofenceCheckResult {
  allowed: boolean;
  distanceMeters: number | null;
  maxRadiusMeters: number;
  latitude: number | null;
  longitude: number | null;
  reason: string;
}

function checkRestaurantGeofence(): Promise<GeofenceCheckResult> {
  const targetLat = Number(process.env.NEXT_PUBLIC_RESTAURANT_LAT || '');
  const targetLng = Number(process.env.NEXT_PUBLIC_RESTAURANT_LNG || '');
  const maxRadiusMeters = Number(
    process.env.NEXT_PUBLIC_GEOFENCE_RADIUS_METERS || '150'
  );

  if (
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLng) ||
    !targetLat ||
    !targetLng
  ) {
    return Promise.resolve({
      allowed: false,
      distanceMeters: null,
      maxRadiusMeters,
      latitude: null,
      longitude: null,
      reason: 'Restaurant GPS coordinates are not configured on the server.',
    });
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      allowed: false,
      distanceMeters: null,
      maxRadiusMeters,
      latitude: null,
      longitude: null,
      reason: 'Location reading is not supported on this device.',
    });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dist = Math.round(
          calculateDistanceMeters(
            pos.coords.latitude,
            pos.coords.longitude,
            targetLat,
            targetLng
          )
        );
        if (dist <= maxRadiusMeters) {
          resolve({
            allowed: true,
            distanceMeters: dist,
            maxRadiusMeters,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            reason: `Inside restaurant (${dist}m)`,
          });
        } else {
          resolve({
            allowed: false,
            distanceMeters: dist,
            maxRadiusMeters,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            reason: `You are ${dist}m away (max allowed: ${maxRadiusMeters}m).`,
          });
        }
      },
      (err) => {
        resolve({
          allowed: false,
          distanceMeters: null,
          maxRadiusMeters,
          latitude: null,
          longitude: null,
          reason:
            err.code === err.PERMISSION_DENIED
              ? 'Allow location access to clock in.'
              : 'Unable to read GPS location.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

export default function ClockInPage() {
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [viewMode, setViewMode] = useState<'DAY' | 'MONTH'>('DAY');
  const [liveTime24, setLiveTime24] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [showMoreOptions, setShowMoreOptions] = useState<boolean>(false);

  const [staffList, setStaffList] = useState<StaffRotaRecord[]>(INITIAL_ROTA_STAFF);
  const [selectedStaffId, setSelectedStaffId] = useState<string>(
    INITIAL_ROTA_STAFF[0].id
  );
  const [manualStaffName, setManualStaffName] = useState<string>('');
  const [role, setRole] = useState<string>(INITIAL_ROTA_STAFF[0].role);
  const [shift, setShift] = useState<ShiftType>('MORNING');
  const [notes, setNotes] = useState<string>('');

  const [biometricRegistered, setBiometricRegistered] = useState<boolean>(false);
  const [checkingBiometric, setCheckingBiometric] = useState<boolean>(false);

  const [entries, setEntries] = useState<AttendanceEntry[]>([]);
  const [selfEntry, setSelfEntry] = useState<AttendanceEntry | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [clockingOutSelf, setClockingOutSelf] = useState<boolean>(false);
  const [registeringBio, setRegisteringBio] = useState<boolean>(false);
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [updatingEntryId, setUpdatingEntryId] = useState<string | null>(null);

  const [locationReadout, setLocationReadout] = useState<string>(
    'GPS checked on clock-in'
  );
  const [banner, setBanner] = useState<{
    type: 'ok' | 'late' | 'flag' | 'off' | 'err';
    text: string;
  } | null>(null);

  // Admin Modals
  const [activeModal, setActiveModal] = useState<'upload-rota' | 'add-staff' | null>(
    null
  );
  const [newStaffName, setNewStaffName] = useState<string>('');
  const [newStaffRole, setNewStaffRole] = useState<string>(ROLES[0]);
  const [newStaffSchedule, setNewStaffSchedule] = useState<
    Record<string, RotaDayValue>
  >({
    Sunday: 'SUNDAY',
    Monday: 'MORNING',
    Tuesday: 'MORNING',
    Wednesday: 'DAY_OFF',
    Thursday: 'AFTERNOON',
    Friday: 'AFTERNOON',
    Saturday: 'MORNING',
  });
  const [savingAdminAction, setSavingAdminAction] = useState<boolean>(false);

  useEffect(() => {
    const now = new Date();
    const today = getLocalDateISO(now);
    setSelectedDate(today);
    setSelectedMonth(today.slice(0, 7));
    setLiveTime24(getLocalTime24(now));

    const timer = setInterval(() => {
      setLiveTime24(getLocalTime24(new Date()));
    }, 15000);

    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => setIsAdmin(Boolean(data?.authenticated)))
      .catch(() => setIsAdmin(false));

    const handleNavAction = (e: Event) => {
      const custom = e as CustomEvent<{ modal?: 'upload-rota' | 'add-staff' }>;
      if (custom.detail?.modal) {
        setActiveModal(custom.detail.modal);
      }
    };
    window.addEventListener('uf:clockin-nav-action', handleNavAction);

    return () => {
      clearInterval(timer);
      window.removeEventListener('uf:clockin-nav-action', handleNavAction);
    };
  }, []);

  const loadStaffRota = useCallback(async () => {
    try {
      const res = await fetch('/api/attendance/rota', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const dbList: StaffRotaRecord[] = data.staff || [];
      if (dbList.length > 0) {
        const normalized = dbList.map((s) =>
          s.staffName.trim().toUpperCase() === 'EMMA'
            ? {
                ...s,
                role: 'Bar / Drinks',
                schedule: {
                  Sunday: 'BAR_1130' as RotaDayValue,
                  Monday: 'BAR_1130' as RotaDayValue,
                  Tuesday: 'DAY_OFF' as RotaDayValue,
                  Wednesday: 'BAR_1130' as RotaDayValue,
                  Thursday: 'BAR_1130' as RotaDayValue,
                  Friday: 'BAR_1130' as RotaDayValue,
                  Saturday: 'BAR_1130' as RotaDayValue,
                },
              }
            : s.staffName.trim().toUpperCase() === 'MUNIRU'
            ? {
                ...s,
                schedule: {
                  ...s.schedule,
                  Tuesday: 'BAR_1130' as RotaDayValue,
                },
              }
            : s
        );
        setStaffList(normalized);
        setSelectedStaffId((prev) =>
          normalized.some((s) => s.id === prev) ? prev : normalized[0].id
        );
      }
    } catch {
      // Fall back to pre-loaded rota staff
    }
  }, []);

  const loadLogs = useCallback(async () => {
    if (!isAdmin) {
      setEntries([]);
      setLoading(false);
      return;
    }

    if (viewMode === 'MONTH' && selectedMonth) {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/attendance?month=${encodeURIComponent(selectedMonth)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        setEntries(data.entries || []);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!selectedDate) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/attendance?date=${encodeURIComponent(selectedDate)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      setEntries(data.entries || []);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, viewMode, selectedDate, selectedMonth]);

  useEffect(() => {
    loadStaffRota();
  }, [loadStaffRota]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const sundayMode = selectedDate ? isSundayDate(selectedDate) : false;
  const dayName = selectedDate ? getDayLabel(selectedDate) : '';

  const selectedStaffRecord = useMemo(
    () => staffList.find((s) => s.id === selectedStaffId) || null,
    [staffList, selectedStaffId]
  );

  const effectiveStaffName =
    staffList.length > 0
      ? selectedStaffRecord?.staffName || ''
      : manualStaffName.trim();

  const isBarBoy1130Today = useMemo(
    () =>
      Boolean(
        effectiveStaffName && dayName && hasBarBoy1130Schedule(effectiveStaffName, dayName)
      ),
    [effectiveStaffName, dayName]
  );

  const rotaScheduledSlot: RotaDayValue | null = useMemo(() => {
    if (!dayName) return null;
    if (isBarBoy1130Today) return 'BAR_1130';
    if (!selectedStaffRecord) return null;
    return selectedStaffRecord.schedule?.[dayName] || null;
  }, [selectedStaffRecord, dayName, isBarBoy1130Today]);

  const isScheduledOffDay = rotaScheduledSlot === 'DAY_OFF';

  useEffect(() => {
    if (isBarBoy1130Today) {
      setRole('Bar / Drinks');
    } else if (selectedStaffRecord) {
      setRole(selectedStaffRecord.role || ROLES[0]);
    }
    if (sundayMode) {
      setShift('SUNDAY');
      return;
    }
    if (rotaScheduledSlot === 'AFTERNOON') {
      setShift('AFTERNOON');
    } else if (rotaScheduledSlot === 'MORNING' || rotaScheduledSlot === 'BAR_1130') {
      setShift('MORNING');
    } else if (shift === 'SUNDAY') {
      setShift('MORNING');
    }
  }, [selectedStaffRecord, rotaScheduledSlot, sundayMode, isBarBoy1130Today, shift]);

  // Roster map combining Destiny (static Fridays OFF) + staffList + any extra names from entries
  const fullRosterMap = useMemo(() => {
    const map = new Map<string, StaffRotaRecord>();
    map.set('DESTINY', DESTINY_STATIC_ROTA);

    for (const s of staffList) {
      const upper = s.staffName.trim().toUpperCase();
      if (!upper) continue;
      map.set(upper, upper === 'DESTINY' ? DESTINY_STATIC_ROTA : s);
    }

    for (const e of entries) {
      const upper = e.staffName.trim().toUpperCase();
      if (!upper || upper === 'DESTINY') continue;
      if (!map.has(upper)) {
        map.set(upper, {
          id: `extra-${upper}`,
          staffName: upper,
          role: e.role || 'Staff',
          schedule: {},
        });
      }
    }

    return map;
  }, [staffList, entries]);

  // Automatically account for everyone on the rota who did not clock in
  const accountableEntries = useMemo(() => {
    if (!isAdmin) return [];

    const existingByKey = new Map<string, AttendanceEntry>();
    for (const e of entries) {
      const upper = e.staffName.trim().toUpperCase();
      existingByKey.set(`${upper}|${e.date}`, e);
    }

    const datesToCover =
      viewMode === 'MONTH' && selectedMonth
        ? getDaysInMonthList(selectedMonth)
        : selectedDate
        ? [selectedDate]
        : [];

    const combined: AttendanceEntry[] = [...entries];

    for (const dateISO of datesToCover) {
      for (const [staffUpper, rotaRec] of fullRosterMap.entries()) {
        const key = `${staffUpper}|${dateISO}`;
        if (!existingByKey.has(key)) {
          combined.push(buildAutoEntryForMissingStaff(rotaRec, dateISO));
        }
      }
    }

    return combined.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.staffName.localeCompare(b.staffName);
    });
  }, [isAdmin, entries, viewMode, selectedMonth, selectedDate, fullRosterMap]);

  const refreshSelfEntry = useCallback(async () => {
    if (!effectiveStaffName || !selectedDate) {
      setSelfEntry(null);
      return;
    }

    if (isAdmin) {
      const match =
        entries.find(
          (e) =>
            e.date === selectedDate &&
            e.staffName.trim().toUpperCase() ===
              effectiveStaffName.trim().toUpperCase()
        ) || null;
      setSelfEntry(match);
      return;
    }

    try {
      const res = await fetch(
        `/api/attendance/self?date=${encodeURIComponent(
          selectedDate
        )}&staffName=${encodeURIComponent(effectiveStaffName)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        setSelfEntry(null);
        return;
      }
      const data = await res.json();
      setSelfEntry(data?.entry || null);
    } catch {
      setSelfEntry(null);
    }
  }, [effectiveStaffName, selectedDate, isAdmin, entries]);

  useEffect(() => {
    refreshSelfEntry();
  }, [refreshSelfEntry]);

  const canSelfClockOut = useMemo(() => {
    if (!selfEntry) return false;
    if (
      !selfEntry.clockInTime ||
      selfEntry.clockInTime === '--' ||
      (selfEntry.clockOutTime && selfEntry.clockOutTime !== '--')
    ) {
      return false;
    }
    const now24 = liveTime24 || getLocalTime24(new Date());
    const elapsedMins = getElapsedMinutes(selfEntry.clockInTime, now24);
    return elapsedMins > EIGHT_HOURS_MINUTES;
  }, [selfEntry, liveTime24]);

  useEffect(() => {
    if (!effectiveStaffName) {
      setBiometricRegistered(false);
      return;
    }

    let cancelled = false;
    setCheckingBiometric(true);

    fetch(
      `/api/webauthn/status?staffName=${encodeURIComponent(effectiveStaffName)}`,
      { cache: 'no-store' }
    )
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setBiometricRegistered(Boolean(data?.registered));
        }
      })
      .catch(() => {
        if (!cancelled) setBiometricRegistered(false);
      })
      .finally(() => {
        if (!cancelled) setCheckingBiometric(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveStaffName]);

  const handleRegisterBiometric = async () => {
    if (registeringBio || biometricRegistered || !effectiveStaffName) return;
    setRegisteringBio(true);
    setBanner(null);

    try {
      const optRes = await fetch('/api/webauthn/register-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffName: effectiveStaffName,
          authenticatorAttachment: 'platform',
        }),
      });
      const options = await optRes.json();
      if (!optRes.ok) {
        if (optRes.status === 409) {
          setBiometricRegistered(true);
        }
        setBanner({
          type: 'err',
          text:
            options?.error || 'Could not start Face ID / fingerprint registration.',
        });
        return;
      }

      const attResp = await startRegistration({
        optionsJSON: {
          ...options,
          authenticatorSelection: {
            ...(options?.authenticatorSelection || {}),
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
        },
      });

      const verifyRes = await fetch('/api/webauthn/register-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffName: effectiveStaffName,
          response: attResp,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        setBanner({
          type: 'err',
          text: verifyData?.error || 'Face ID / fingerprint setup failed.',
        });
        return;
      }

      setBiometricRegistered(true);
      setBanner({
        type: 'ok',
        text: `Face ID / fingerprint saved for ${effectiveStaffName}. Tap Clock In anytime.`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text:
          err instanceof Error
            ? `Face ID / fingerprint cancelled: ${err.message}`
            : 'Face ID / fingerprint cancelled.',
      });
    } finally {
      setRegisteringBio(false);
    }
  };

  const handleSyncSampleRotaToDb = async () => {
    if (!isAdmin || savingAdminAction) return;
    setSavingAdminAction(true);
    setBanner(null);

    try {
      const res = await fetch('/api/attendance/rota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPLOAD_ROTA',
          rows: INITIAL_ROTA_STAFF,
        }),
      });

      if (res.ok) {
        await loadStaffRota();
        setBanner({
          type: 'ok',
          text: `Saved weekly rota for ${INITIAL_ROTA_STAFF.length} staff members (including EMMA & MUNIRU bar rules, excluding Destiny) to database.`,
        });
      } else {
        const data = await res.json();
        setBanner({
          type: 'err',
          text: data?.error || 'Could not sync weekly rota.',
        });
      }
    } finally {
      setSavingAdminAction(false);
    }
  };

  const handleReconcileAbsents = async () => {
    if (!isAdmin || reconciling) return;
    setReconciling(true);
    setBanner(null);

    try {
      if (viewMode === 'DAY' && selectedDate) {
        const existingNames = new Set(
          entries.map((item) => item.staffName.trim().toUpperCase())
        );

        let absentCount = 0;
        let offCount = 0;

        for (const [staffUpper, rotaRec] of fullRosterMap.entries()) {
          if (existingNames.has(staffUpper)) continue;
          const autoRec = buildAutoEntryForMissingStaff(rotaRec, selectedDate);
          if (autoRec.status === 'DAY_OFF') offCount += 1;
          else absentCount += 1;

          await fetch('/api/attendance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...autoRec,
              id: `att-${autoRec.status === 'DAY_OFF' ? 'off' : 'abs'}-${selectedDate}-${staffUpper
                .replace(/\s+/g, '-')
                .toLowerCase()}-${Math.random().toString(36).slice(2, 6)}`,
            }),
          });
        }

        await loadLogs();
        setBanner({
          type: 'ok',
          text: `Saved ${absentCount} ABSENT and ${offCount} DAY OFF record(s) for ${selectedDate} per rota.`,
        });
        return;
      }

      const targetMonth = selectedMonth || selectedDate.slice(0, 7);
      const res = await fetch('/api/attendance/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: targetMonth }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: 'err',
          text: data?.error || 'Failed to reconcile absents.',
        });
        return;
      }
      await loadLogs();
      setBanner({
        type: 'ok',
        text: `Reconciled ${targetMonth}: ${data.createdAbsents} absent record(s) logged.`,
      });
    } finally {
      setReconciling(false);
    }
  };

  const handleUpdateEntryStatus = async (
    entry: AttendanceEntry,
    nextStatus: AttendanceStatus
  ) => {
    if (!isAdmin || updatingEntryId) return;
    setUpdatingEntryId(entry.id);
    setBanner(null);

    try {
      const minutesLate =
        nextStatus === 'LATE' ? Math.max(1, entry.minutesLate || 5) : 0;
      const penaltyGhs = nextStatus === 'LATE' ? 20 : 0;

      const isVirtualAutoEntry = entry.id.startsWith('auto-');
      const res = await fetch('/api/attendance', {
        method: isVirtualAutoEntry ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isVirtualAutoEntry
            ? {
                ...entry,
                id: `att-admin-${entry.date}-${Math.random()
                  .toString(36)
                  .slice(2, 7)}`,
                status: nextStatus,
                minutesLate,
                penaltyGhs,
                notes: `Set by admin: ${STATUS_LABELS[nextStatus] || nextStatus}`,
              }
            : {
                id: entry.id,
                status: nextStatus,
                minutesLate,
                penaltyGhs,
              }
        ),
      });

      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: 'err',
          text: data?.error || `Could not update status for ${entry.staffName}.`,
        });
        return;
      }

      const updated: AttendanceEntry = data?.entry || {
        ...entry,
        status: nextStatus,
        minutesLate,
        penaltyGhs,
        monthlyFlagged: false,
      };

      setEntries((prev) => {
        const withoutOld = prev.filter((item) => item.id !== entry.id);
        return [updated, ...withoutOld];
      });

      setBanner({
        type: 'ok',
        text: `Updated ${entry.staffName} to ${STATUS_LABELS[nextStatus] || nextStatus}.`,
      });
    } finally {
      setUpdatingEntryId(null);
    }
  };

  const handleClockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isScheduledOffDay || !selectedDate || !effectiveStaffName) {
      return;
    }

    setSubmitting(true);
    setBanner(null);

    try {
      const geo = await checkRestaurantGeofence();
      setLocationReadout(geo.reason);

      if (!geo.allowed) {
        const nowTime = getLocalTime24(new Date());
        fetch('/api/attendance/location-alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            staffName: effectiveStaffName,
            role,
            date: selectedDate,
            time12: formatDisplayTime12(nowTime),
            distanceMeters: geo.distanceMeters,
            maxRadiusMeters: geo.maxRadiusMeters,
            latitude: geo.latitude,
            longitude: geo.longitude,
            reason: geo.reason,
          }),
        }).catch(() => {});

        setBanner({
          type: 'err',
          text: `${geo.reason} Clock-in blocked and alert sent to josepholaitan18@gmail.com.`,
        });
        return;
      }

      let authResponse = null;
      if (!isAdmin) {
        const optRes = await fetch('/api/webauthn/auth-options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staffName: effectiveStaffName }),
        });
        const authOptions = await optRes.json();
        if (!optRes.ok) {
          setBanner({
            type: 'err',
            text:
              authOptions?.error ||
              'Register your Face ID or fingerprint first before clocking in.',
          });
          return;
        }

        authResponse = await startAuthentication({
          optionsJSON: {
            ...authOptions,
            userVerification: 'required',
          },
        });
      }

      const now = new Date();
      const currentTime = getLocalTime24(now);
      setLiveTime24(currentTime);

      const effectiveShift: ShiftType = sundayMode ? 'SUNDAY' : shift;
      const staffUpper = effectiveStaffName.trim().toUpperCase();
      const evaluation = evaluateClockInWithBarRule(
        staffUpper,
        selectedDate,
        effectiveShift,
        currentTime
      );

      const barNote = isBarBoy1130Today
        ? 'Bar Boy (11:30 AM reporting time)'
        : '';
      const combinedNote = [notes.trim(), barNote].filter(Boolean).join(' • ');

      const payload: AttendanceEntry & { authResponse: unknown } = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: selectedDate,
        dayName,
        staffName: effectiveStaffName,
        authResponse,
        role: isBarBoy1130Today ? 'Bar / Drinks' : role,
        shift: effectiveShift,
        status: evaluation.status,
        clockInTime: currentTime,
        clockOutTime: '--',
        minutesLate: evaluation.minutesLate,
        penaltyGhs: evaluation.penaltyGhs,
        notes: combinedNote,
      };

      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const saved = await res.json();
      if (!res.ok) {
        setBanner({
          type: 'err',
          text: saved?.error || 'Could not save clock-in. Try again.',
        });
        return;
      }

      const enriched: AttendanceEntry = {
        ...payload,
        penaltyGhs: Number(saved.penaltyGhs ?? payload.penaltyGhs),
        monthlyLateCount: Number(saved.monthlyLateCount ?? 0),
        monthlyFlagged: Boolean(saved.monthlyFlagged),
      };

      setSelfEntry(enriched);
      if (isAdmin) {
        setEntries((prev) => [enriched, ...prev]);
      }
      setManualStaffName('');
      setNotes('');

      if (evaluation.status === 'LATE') {
        const count = enriched.monthlyLateCount || 1;
        if (enriched.monthlyFlagged) {
          setBanner({
            type: 'flag',
            text: `LATE (${evaluation.minutesLate}m past ${evaluation.cutoffLabel}) • GHS 20 fine • Monthly flag #${count} (>2 lates).`,
          });
        } else {
          setBanner({
            type: 'late',
            text: `LATE at ${formatDisplayTime12(currentTime)} (${evaluation.minutesLate}m past ${evaluation.cutoffLabel}) • GHS 20 fine (Late #${count}).`,
          });
        }
      } else {
        setBanner({
          type: 'ok',
          text: `Clocked in ON TIME at ${formatDisplayTime12(currentTime)} (Cutoff ${evaluation.cutoffLabel}).`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text:
          err instanceof Error
            ? `Face ID / fingerprint check failed: ${err.message}`
            : 'Face ID / fingerprint verification was cancelled.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfClockOut = async () => {
    if (!selfEntry || !canSelfClockOut || clockingOutSelf) return;
    setClockingOutSelf(true);
    setBanner(null);

    try {
      if (!isAdmin) {
        const optRes = await fetch('/api/webauthn/auth-options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staffName: selfEntry.staffName }),
        });
        const authOptions = await optRes.json();
        if (!optRes.ok) {
          setBanner({
            type: 'err',
            text:
              authOptions?.error ||
              'Register your Face ID or fingerprint first before clocking out.',
          });
          return;
        }
        await startAuthentication({
          optionsJSON: {
            ...authOptions,
            userVerification: 'required',
          },
        });
      }

      const outTime = getLocalTime24(new Date());
      setLiveTime24(outTime);

      const res = await fetch('/api/attendance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selfEntry.id, clockOutTime: outTime }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setBanner({
          type: 'err',
          text: data?.error || 'Could not record clock-out.',
        });
        return;
      }

      setSelfEntry((prev) => (prev ? { ...prev, clockOutTime: outTime } : null));
      if (isAdmin) {
        setEntries((prev) =>
          prev.map((item) =>
            item.id === selfEntry.id ? { ...item, clockOutTime: outTime } : item
          )
        );
      }
      setBanner({
        type: 'ok',
        text: `${selfEntry.staffName} clocked out at ${formatDisplayTime12(outTime)}.`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text:
          err instanceof Error
            ? `Face ID / fingerprint check failed: ${err.message}`
            : 'Face ID / fingerprint verification was cancelled.',
      });
    } finally {
      setClockingOutSelf(false);
    }
  };

  const handleMarkDayOff = async () => {
    if (submitting || isScheduledOffDay || !selectedDate || !effectiveStaffName) {
      return;
    }

    setSubmitting(true);
    setBanner(null);

    try {
      let authResponse = null;
      if (!isAdmin) {
        const optRes = await fetch('/api/webauthn/auth-options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staffName: effectiveStaffName }),
        });
        const authOptions = await optRes.json();
        if (!optRes.ok) {
          setBanner({
            type: 'err',
            text:
              authOptions?.error ||
              'Register your Face ID or fingerprint first before submitting.',
          });
          return;
        }
        authResponse = await startAuthentication({
          optionsJSON: {
            ...authOptions,
            userVerification: 'required',
          },
        });
      }

      const payload: AttendanceEntry & { authResponse: unknown } = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: selectedDate,
        dayName,
        staffName: effectiveStaffName,
        authResponse,
        role: isBarBoy1130Today ? 'Bar / Drinks' : role,
        shift: sundayMode ? 'SUNDAY' : shift,
        status: 'DAY_OFF',
        clockInTime: '--',
        clockOutTime: '--',
        minutesLate: 0,
        penaltyGhs: 0,
        notes: notes.trim() || 'Scheduled Day Off',
      };

      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const saved = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: saved?.error || 'Could not record day off.' });
        return;
      }

      setSelfEntry(payload);
      if (isAdmin) {
        setEntries((prev) => [payload, ...prev]);
      }
      setManualStaffName('');
      setNotes('');
      setBanner({
        type: 'off',
        text: `${payload.staffName} marked DAY OFF for ${selectedDate}.`,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClockOut = async (entry: AttendanceEntry) => {
    if (isScheduledOffDay) return;
    const outTime = getLocalTime24(new Date());
    setLiveTime24(outTime);

    const res = await fetch('/api/attendance', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: entry.id, clockOutTime: outTime }),
    });

    if (res.ok) {
      setEntries((prev) =>
        prev.map((item) =>
          item.id === entry.id ? { ...item, clockOutTime: outTime } : item
        )
      );
      setBanner({
        type: 'ok',
        text: `${entry.staffName} clocked out at ${formatDisplayTime12(outTime)}.`,
      });
    }
  };

  const handleSaveNewStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || savingAdminAction || !newStaffName.trim()) return;
    setSavingAdminAction(true);

    try {
      const res = await fetch('/api/attendance/rota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_STAFF',
          staffName: newStaffName.trim().toUpperCase(),
          role: newStaffRole,
          schedule: newStaffSchedule,
        }),
      });

      if (res.ok) {
        await loadStaffRota();
        setBanner({
          type: 'ok',
          text: `Staff member "${newStaffName.trim().toUpperCase()}" added to the rota.`,
        });
        setNewStaffName('');
        setActiveModal(null);
      } else {
        const data = await res.json();
        setBanner({ type: 'err', text: data?.error || 'Failed to add staff.' });
      }
    } finally {
      setSavingAdminAction(false);
    }
  };

  const handleDownloadRotaTemplate = () => {
    const header =
      'Staff Name,Role,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday';
    const sample1 = 'EMMA,Bar / Drinks,11:30,OFF,11:30,11:30,11:30,11:30,11:30';
    const sample2 = 'MUNIRU,Front Morning Shift,AM,11:30,OFF,AM,AM,PM,11AM';
    const blob = new Blob([[header, sample1, sample2].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'urban-flames-weekly-rota-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRotaFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isAdmin) return;

    setSavingAdminAction(true);
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length < 2) {
        setBanner({ type: 'err', text: 'Rota CSV file is empty.' });
        return;
      }

      const rows = lines
        .slice(1)
        .map((line) => {
          const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
          const [name, staffRole, mon, tue, wed, thu, fri, sat, sun] = cols;
          const cleanName = (name || '').trim();
          if (!cleanName || cleanName.toUpperCase() === 'DESTINY') return null;

          const upper = cleanName.toUpperCase();
          return {
            staffName: upper,
            role: upper === 'EMMA' ? 'Bar / Drinks' : staffRole || 'Front / General',
            schedule:
              upper === 'EMMA'
                ? {
                    Monday: 'BAR_1130' as RotaDayValue,
                    Tuesday: 'DAY_OFF' as RotaDayValue,
                    Wednesday: 'BAR_1130' as RotaDayValue,
                    Thursday: 'BAR_1130' as RotaDayValue,
                    Friday: 'BAR_1130' as RotaDayValue,
                    Saturday: 'BAR_1130' as RotaDayValue,
                    Sunday: 'BAR_1130' as RotaDayValue,
                  }
                : {
                    Monday: normalizeRotaToken(mon || 'AM', false),
                    Tuesday:
                      upper === 'MUNIRU'
                        ? ('BAR_1130' as RotaDayValue)
                        : normalizeRotaToken(tue || 'AM', false),
                    Wednesday: normalizeRotaToken(wed || 'AM', false),
                    Thursday: normalizeRotaToken(thu || 'PM', false),
                    Friday: normalizeRotaToken(fri || 'PM', false),
                    Saturday: normalizeRotaToken(sat || 'AM', false),
                    Sunday: normalizeRotaToken(sun || '11AM', true),
                  },
          };
        })
        .filter(Boolean);

      const res = await fetch('/api/attendance/rota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UPLOAD_ROTA', rows }),
      });

      if (res.ok) {
        await loadStaffRota();
        setBanner({
          type: 'ok',
          text: `Weekly rota uploaded for ${rows.length} staff member(s).`,
        });
        setActiveModal(null);
      } else {
        const data = await res.json();
        setBanner({
          type: 'err',
          text: data?.error || 'Failed to upload weekly rota.',
        });
      }
    } finally {
      setSavingAdminAction(false);
      e.target.value = '';
    }
  };

  // Export real Excel (.xlsx) matching the uploaded timesheet format + timestamps & totals
  const handleExportExcelReport = () => {
    if (!isAdmin) return;

    const targetMonth =
      viewMode === 'MONTH' && selectedMonth
        ? selectedMonth
        : (selectedDate || getLocalDateISO(new Date())).slice(0, 7);

    const monthDates = getDaysInMonthList(targetMonth);
    const [yearStr, monthNumStr] = targetMonth.split('-');
    const yearNum = Number(yearStr);
    const monthNum = Number(monthNumStr);
    void monthNum;
    const lastDayOfMonth = monthDates.length;

    const rosterMap = fullRosterMap;

    const entryLookup = new Map<string, AttendanceEntry>();
    for (const e of entries) {
      const upper = e.staffName.trim().toUpperCase();
      entryLookup.set(`${upper}|${e.date}`, e);
    }

    const aoa: (string | number | null)[][] = [];
    aoa.push([
      'URBAN FLAME',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      'P',
      'Present',
      null,
      null,
      'S',
      'Sick',
    ]);

    aoa.push([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      'Work Days',
      null,
      null,
      null,
      null,
      null,
      null,
      'R',
      'Off',
      null,
      null,
      'A',
      'Unpaid absence',
    ]);

    aoa.push([
      'Restaurant :',
      'URBAN FLAME',
      null,
      null,
      null,
      null,
      null,
      'PERIOD :',
      null,
      null,
      'FROM',
      `${yearNum}-${monthNumStr}-01`,
      null,
      null,
      null,
      null,
      null,
      null,
      'TO',
      `${yearNum}-${monthNumStr}-${String(lastDayOfMonth).padStart(2, '0')}`,
      null,
      null,
      null,
      null,
      null,
      null,
      lastDayOfMonth,
      null,
      null,
      null,
      null,
      null,
      null,
      'ML',
      'Maternity leave',
      null,
      null,
      'AP',
      'Paid legal absence',
    ]);

    aoa.push([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      'PL',
      'Paid Leave',
      null,
      null,
      'LO',
      'Lay-off',
    ]);

    aoa.push([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      'PN',
      'Late / Penalty',
      null,
      null,
      'T',
      'Transferred',
    ]);

    aoa.push([]);

    const row7: (string | number | null)[] = new Array(44).fill(null);
    row7[32] = 'SUMMARY';
    row7[43] = 'Numb of Days to be paid';
    aoa.push(row7);

    const row8: (string | number | null)[] = ['NAMES', 'E.Num'];
    for (let d = 1; d <= 31; d++) row8.push(d);
    for (const code of REPORT_CODES) row8.push(code);
    row8.push(null);
    aoa.push(row8);

    aoa.push(['STAFF']);

    const grandTotals: Record<ReportCode, number> = {
      P: 0,
      R: 0,
      PL: 0,
      ML: 0,
      S: 0,
      PN: 0,
      A: 0,
      AP: 0,
      LO: 0,
      T: 0,
    };

    const commentsToAttach: {
      rowIdx: number;
      colIdx: number;
      text: string;
    }[] = [];

    const timestampRows: (string | number | null)[][] = [
      ['Staff Name', 'Date', 'Day', 'Code', 'Status', 'Clock In', 'Clock Out', 'Notes'],
    ];

    let empNum = 1;
    for (const [staffUpper, rotaRec] of rosterMap.entries()) {
      const rowIdx = aoa.length;

      const counts: Record<ReportCode, number> = {
        P: 0,
        R: 0,
        PL: 0,
        ML: 0,
        S: 0,
        PN: 0,
        A: 0,
        AP: 0,
        LO: 0,
        T: 0,
      };

      const dayValues: (string | number | null)[] = [];
      for (let d = 1; d <= 31; d++) {
        const dayStr = String(d).padStart(2, '0');
        const dateISO = `${targetMonth}-${dayStr}`;
        if (d > lastDayOfMonth) {
          dayValues.push(null);
          continue;
        }

        const matched =
          entryLookup.get(`${staffUpper}|${dateISO}`) ||
          buildAutoEntryForMissingStaff(rotaRec, dateISO);
        const code = mapEntryToReportCode(matched, dateISO, staffUpper, rotaRec);
        counts[code] += 1;
        grandTotals[code] += 1;
        dayValues.push(code);

        const in12 =
          matched && matched.clockInTime && matched.clockInTime !== '--'
            ? formatDisplayTime12(matched.clockInTime)
            : '--';
        const out12 =
          matched && matched.clockOutTime && matched.clockOutTime !== '--'
            ? formatDisplayTime12(matched.clockOutTime)
            : '--';
        const wkName = getDayLabel(dateISO);
        const noteText =
          matched?.notes ||
          (staffUpper === 'DESTINY' && wkName === 'Friday'
            ? 'Static Friday Off Day'
            : hasBarBoy1130Schedule(staffUpper, wkName)
            ? 'Bar Boy (11:30 AM)'
            : '');

        commentsToAttach.push({
          rowIdx,
          colIdx: 2 + (d - 1),
          text: `${staffUpper} (${dateISO} - ${wkName})\nCode: ${code}\nIn: ${in12} | Out: ${out12}${
            noteText ? `\nNote: ${noteText}` : ''
          }`,
        });

        timestampRows.push([
          staffUpper,
          dateISO,
          wkName,
          code,
          STATUS_LABELS[matched.status] || matched.status,
          in12,
          out12,
          noteText,
        ]);
      }

      const totalCodeCounts = REPORT_CODES.map((c) => counts[c]);
      const totalDaysPaid = counts.P + counts.PN + counts.PL + counts.AP;

      aoa.push([
        staffUpper,
        empNum++,
        ...dayValues,
        ...totalCodeCounts,
        totalDaysPaid,
      ]);
    }

    aoa.push([]);
    aoa.push([
      'TOTAL',
      null,
      ...new Array(31).fill(null),
      ...REPORT_CODES.map((c) => grandTotals[c]),
      grandTotals.P + grandTotals.PN + grandTotals.PL + grandTotals.AP,
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    for (const c of commentsToAttach) {
      const cellRef = XLSX.utils.encode_cell({ r: c.rowIdx, c: c.colIdx });
      if (ws[cellRef]) {
        ws[cellRef].c = [{ a: 'Urban Flames', t: c.text }];
      }
    }

    ws['!cols'] = [
      { wch: 24 },
      { wch: 8 },
      ...new Array(31).fill({ wch: 5 }),
      ...REPORT_CODES.map(() => ({ wch: 6 })),
      { wch: 18 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, targetMonth);

    const tsWs = XLSX.utils.aoa_to_sheet(timestampRows);
    tsWs['!cols'] = [
      { wch: 22 },
      { wch: 14 },
      { wch: 12 },
      { wch: 8 },
      { wch: 24 },
      { wch: 12 },
      { wch: 12 },
      { wch: 28 },
    ];
    XLSX.utils.book_append_sheet(wb, tsWs, 'Timestamps');

    XLSX.writeFile(wb, `urban-flames-timesheet-${targetMonth}.xlsx`);
  };

  const summary = useMemo(() => {
    return accountableEntries.reduce(
      (acc, e) => {
        if (e.status === 'ON_TIME') acc.onTime += 1;
        else if (e.status === 'LATE') {
          acc.late += 1;
          acc.totalFinesGhs += Number(e.penaltyGhs || 20);
        } else if (e.status === 'ABSENT') acc.absent += 1;
        else if (
          e.status === 'LEAVE' ||
          e.status === 'MATERNITY_LEAVE' ||
          e.status === 'SICK_WITH_EXCUSE' ||
          e.status === 'SICK_WITHOUT_EXCUSE' ||
          e.status === 'DAY_OFF'
        ) {
          acc.away += 1;
        }
        if (e.monthlyFlagged) acc.flagged += 1;
        return acc;
      },
      { onTime: 0, late: 0, absent: 0, away: 0, totalFinesGhs: 0, flagged: 0 }
    );
  }, [accountableEntries]);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Day',
      'Staff Name',
      'Role',
      'Shift',
      'Status',
      'Clock In',
      'Clock Out',
      'Minutes Late',
      'Fine (GHS)',
      'Monthly Flagged (>2 Lates)',
      'Notes',
    ];

    const lines = [
      headers.join(','),
      ...accountableEntries.map((e) =>
        [
          e.date,
          e.dayName,
          `"${e.staffName.replace(/"/g, '""')}"`,
          `"${e.role}"`,
          e.shift,
          e.status,
          formatDisplayTime12(e.clockInTime),
          formatDisplayTime12(e.clockOutTime),
          e.minutesLate,
          e.penaltyGhs || 0,
          e.monthlyFlagged ? 'YES' : 'NO',
          `"${(e.notes || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const tag = viewMode === 'MONTH' ? selectedMonth : selectedDate;
    a.href = url;
    a.download = `urban-flames-attendance-${tag || 'log'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-3.5 py-4 sm:max-w-4xl sm:space-y-5 sm:px-6 sm:py-6">
      {/* Compact Top Clock Bar */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs sm:p-4">
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold text-stone-900 sm:text-lg">
            Urban Flames Clock-In
          </h1>
          <p className="truncate text-xs text-stone-500">
            {dayName ? `${dayName}, ${selectedDate}` : 'Loading...'}
            <span className="hidden sm:inline">
              {' '}
              • {fullRosterMap.size} staff on rota • GHS 20 late fine
            </span>
          </p>
          <p className="mt-0.5 hidden items-center gap-1 text-[11px] font-medium text-stone-600 sm:inline-flex">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>{locationReadout}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              disabled={savingAdminAction}
              onClick={handleSyncSampleRotaToDb}
              className="hidden items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-50 sm:inline-flex"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {savingAdminAction ? 'Syncing...' : 'Sync Rota'}
            </button>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
            <Clock className="h-4 w-4 text-amber-700" />
            <span className="text-sm font-bold text-amber-950">
              {liveTime24 ? formatDisplayTime12(liveTime24) : '--:--'}
            </span>
          </div>
        </div>
      </div>

      {/* Status / Alert Banner */}
      {banner && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-3.5 py-3 text-xs font-semibold sm:px-4 sm:text-sm ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : banner.type === 'flag'
              ? 'border-rose-300 bg-rose-100 text-rose-950'
              : banner.type === 'late'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : banner.type === 'off'
              ? 'border-sky-200 bg-sky-50 text-sky-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {banner.type === 'flag' ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-700" />
          ) : banner.type === 'late' || banner.type === 'err' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Simple Mobile-First Clock-In Card */}
      <form
        onSubmit={handleClockIn}
        className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5"
      >
        {/* 1. Staff Selector */}
        <div>
          <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-stone-600">
            Select Your Name
          </label>
          {staffList.length > 0 ? (
            <select
              value={selectedStaffId}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base font-medium text-stone-900 focus:border-amber-500 focus:outline-hidden sm:text-sm"
            >
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.staffName}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              required
              placeholder="Enter your name"
              value={manualStaffName}
              onChange={(e) => setManualStaffName(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-base text-stone-900 focus:border-amber-500 focus:outline-hidden sm:text-sm"
            />
          )}
        </div>

        {/* 2. Face ID / Fingerprint Setup (Only if not yet registered) */}
        {effectiveStaffName && !checkingBiometric && !biometricRegistered && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
            <div className="flex items-center gap-2 text-xs text-stone-800">
              <ScanFace className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {' '}
                <strong>{effectiveStaffName}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={registeringBio}
              onClick={handleRegisterBiometric}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Fingerprint className="h-3.5 w-3.5" />
              {registeringBio ? 'Scanning...' : 'Enable Face ID / Touch'}
            </button>
          </div>
        )}

        {effectiveStaffName && biometricRegistered && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
            <ScanFace className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>Face ID / fingerprint active for {effectiveStaffName}</span>
          </div>
        )}

        {/* Active Clock-In Status Summary for Selected Staff */}
        {selfEntry &&
          selfEntry.clockInTime &&
          selfEntry.clockInTime !== '--' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-800">
              <span>
                Clocked in at{' '}
                <strong>{formatDisplayTime12(selfEntry.clockInTime)}</strong>
                {selfEntry.clockOutTime && selfEntry.clockOutTime !== '--' ? (
                  <>
                    {' '}
                    • Clocked out at{' '}
                    <strong>{formatDisplayTime12(selfEntry.clockOutTime)}</strong>
                  </>
                ) : null}
              </span>
            </div>
          )}

        {/* 3. Today's Rota Shift */}
        {rotaScheduledSlot && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
              isScheduledOffDay
                ? 'border-sky-300 bg-sky-50 text-sky-950'
                : isBarBoy1130Today
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-stone-200 bg-stone-50 text-stone-900'
            }`}
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              {isScheduledOffDay
                ? 'DAY OFF today — Clock-in disabled'
                : isBarBoy1130Today
                ? 'Bar Boy Shift • Reporting / Cutoff 11:30 AM'
                : rotaScheduledSlot === 'SUNDAY'
                ? 'Sunday Shift • Cutoff 11:00 AM'
                : rotaScheduledSlot === 'MORNING'
                ? 'Morning Shift • Cutoff 8:00 AM'
                : 'Afternoon Shift • Cutoff 2:00 PM'}
            </span>
          </div>
        )}

        {/* Shift Switcher (when not Day Off, Bar Boy 11:30, or Sunday) */}
        {!isScheduledOffDay && !sundayMode && !isBarBoy1130Today && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setShift('MORNING')}
              className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                shift === 'MORNING'
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-300 bg-white text-stone-700'
              }`}
            >
              Morning (8:00 AM)
            </button>
            <button
              type="button"
              onClick={() => setShift('AFTERNOON')}
              className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                shift === 'AFTERNOON'
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-300 bg-white text-stone-700'
              }`}
            >
              Afternoon (2:00 PM)
            </button>
          </div>
        )}

        {/* Collapsible Extra Fields on Mobile (Always visible on sm+) */}
        <div className="sm:hidden">
          <button
            type="button"
            onClick={() => setShowMoreOptions((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600"
          >
            {showMoreOptions ? (
              <>
                <ChevronUp className="h-4 w-4" /> Hide date, role &amp; note
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" /> Change date, role or add note
              </>
            )}
          </button>
        </div>

        <div
          className={`${
            showMoreOptions ? 'block' : 'hidden'
          } space-y-3.5 sm:block`}
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  if (e.target.value) setSelectedMonth(e.target.value.slice(0, 7));
                }}
                className="min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Role
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
              Note (Optional)
            </label>
            <input
              type="text"
              disabled={isScheduledOffDay}
              placeholder="Optional note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-hidden disabled:bg-stone-100"
            />
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
          <button
            type="submit"
            disabled={submitting || isScheduledOffDay || !effectiveStaffName}
            className="inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-base font-bold text-white shadow-xs hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
          >
            <UserCheck className="h-5 w-5 sm:h-4 sm:w-4" />
            {isScheduledOffDay
              ? 'Day Off'
              : submitting
              ? 'Verifying Face ID / Touch...'
              : 'Clock In'}
          </button>

          <button
            type="button"
            disabled={submitting || isScheduledOffDay || !effectiveStaffName}
            onClick={handleMarkDayOff}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-900 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CalendarOff className="h-4 w-4" />
            Mark Day Off
          </button>
        </div>

        {/* Clock Out: only appears after clocking in and working > 8 hours */}
        {canSelfClockOut && (
          <div className="pt-1">
            <button
              type="button"
              disabled={clockingOutSelf}
              onClick={handleSelfClockOut}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-3 text-sm font-bold text-white shadow-xs hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              {clockingOutSelf
                ? 'Recording Clock Out...'
                : `Clock Out (${liveTime24 ? formatDisplayTime12(liveTime24) : 'Now'})`}
            </button>
          </div>
        )}
      </form>

      {/* Admin-Only: Summary Counters, Monthly Pull & Attendance Register */}
      {isAdmin && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center shadow-2xs">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                On Time
              </p>
              <p className="mt-1 text-xl font-bold text-emerald-700">
                {summary.onTime}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center shadow-2xs">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Late (GHS 20 ea)
              </p>
              <p className="mt-1 text-xl font-bold text-amber-700">
                {summary.late}{' '}
                <span className="text-xs font-semibold">
                  (GHS {summary.totalFinesGhs})
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center shadow-2xs">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Absent
              </p>
              <p className="mt-1 text-xl font-bold text-rose-700">
                {summary.absent}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center shadow-2xs">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Leave / Sick / Off
              </p>
              <p className="mt-1 text-xl font-bold text-sky-800">
                {summary.away}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs">
            <div className="flex flex-col gap-2.5 border-b border-stone-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-stone-900">
                  Register ({viewMode === 'MONTH' ? selectedMonth : selectedDate})
                </h2>

                <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setViewMode('DAY')}
                    className={`rounded-md px-2.5 py-1 ${
                      viewMode === 'DAY'
                        ? 'bg-white text-stone-900 shadow-2xs'
                        : 'text-stone-600'
                    }`}
                  >
                    Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('MONTH')}
                    className={`rounded-md px-2.5 py-1 ${
                      viewMode === 'MONTH'
                        ? 'bg-white text-stone-900 shadow-2xs'
                        : 'text-stone-600'
                    }`}
                  >
                    Full Month
                  </button>
                </div>

                {viewMode === 'MONTH' && (
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-800"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={handleReconcileAbsents}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-40"
                >
                  <UserX className="h-3.5 w-3.5" />
                  {reconciling ? 'Saving...' : 'Save Auto Absent / Off'}
                </button>

                <button
                  type="button"
                  onClick={handleExportExcelReport}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-950 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Export Excel (.xlsx)
                </button>

                <button
                  type="button"
                  disabled={accountableEntries.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-sm text-stone-500">
                Loading attendance records...
              </div>
            ) : accountableEntries.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">
                No attendance entries recorded for this period yet.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {accountableEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-stone-900">
                          {entry.staffName}
                        </span>
                        <span className="text-xs font-medium text-stone-500">
                          {entry.date} ({entry.dayName})
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            entry.status === 'ON_TIME'
                              ? 'bg-emerald-100 text-emerald-800'
                              : entry.status === 'LATE'
                              ? 'bg-amber-100 text-amber-900'
                              : entry.status === 'ABSENT' ||
                                entry.status === 'SICK_WITHOUT_EXCUSE'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {entry.status === 'ON_TIME'
                            ? 'ON TIME'
                            : entry.status === 'LATE'
                            ? `LATE (${entry.minutesLate}m) • GHS ${entry.penaltyGhs || 20}`
                            : STATUS_LABELS[entry.status] || entry.status}
                        </span>
                        {entry.id.startsWith('auto-') && (
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600">
                            AUTO
                          </span>
                        )}
                        {entry.monthlyFlagged && (
                          <span className="rounded-full bg-rose-700 px-2.5 py-0.5 text-xs font-bold text-white">
                            FLAGGED (&gt;2 LATES)
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-stone-500">
                        Shift: <strong>{entry.shift}</strong> • In:{' '}
                        <strong>{formatDisplayTime12(entry.clockInTime)}</strong> • Out:{' '}
                        <strong>{formatDisplayTime12(entry.clockOutTime)}</strong>
                        {entry.notes ? ` • ${entry.notes}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      <select
                        aria-label={`Change status for ${entry.staffName}`}
                        disabled={updatingEntryId === entry.id}
                        value={entry.status}
                        onChange={(e) =>
                          handleUpdateEntryStatus(
                            entry,
                            e.target.value as AttendanceStatus
                          )
                        }
                        className="min-h-10 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-800 focus:border-amber-500 focus:outline-hidden disabled:opacity-50"
                      >
                        <option value="ON_TIME">On Time</option>
                        <option value="LATE">Late (GHS 20)</option>
                        <option value="ABSENT">Absent</option>
                        <option value="DAY_OFF">Day Off</option>
                        <option value="LEAVE">Leave</option>
                        <option value="MATERNITY_LEAVE">Maternity Leave</option>
                        <option value="SICK_WITH_EXCUSE">
                          Sick with Excuse Duty
                        </option>
                        <option value="SICK_WITHOUT_EXCUSE">
                          Sick without Excuse Duty
                        </option>
                      </select>

                      {entry.status !== 'DAY_OFF' &&
                        entry.status !== 'ABSENT' &&
                        entry.status !== 'LEAVE' &&
                        entry.status !== 'MATERNITY_LEAVE' &&
                        entry.status !== 'SICK_WITH_EXCUSE' &&
                        entry.status !== 'SICK_WITHOUT_EXCUSE' &&
                        entry.clockOutTime === '--' && (
                          <button
                            type="button"
                            disabled={isScheduledOffDay}
                            onClick={() => handleClockOut(entry)}
                            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            Clock Out
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Admin Modal 1: Add New Staff + Weekly Shift Schedule */}
      {isAdmin && activeModal === 'add-staff' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-amber-600" />
                <h3 className="text-base font-bold text-stone-900">
                  Add New Staff &amp; Weekly Shift
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewStaff} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Staff Full Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. KOFI BOATENG"
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-stone-600">
                    Role
                  </label>
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <p className="text-xs font-bold uppercase text-stone-600">
                  Assign Weekly Rota (1 Day Off + Shifts)
                </p>
                {WEEK_DAYS.map((day) => (
                  <div
                    key={day}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-stone-800">{day}</span>
                    <select
                      value={newStaffSchedule[day]}
                      onChange={(e) =>
                        setNewStaffSchedule((prev) => ({
                          ...prev,
                          [day]: e.target.value as RotaDayValue,
                        }))
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800"
                    >
                      {day === 'Sunday' ? (
                        <>
                          <option value="SUNDAY">Sunday Shift (11:00 AM)</option>
                          <option value="BAR_1130">Bar Boy (11:30 AM)</option>
                          <option value="DAY_OFF">Day Off</option>
                        </>
                      ) : (
                        <>
                          <option value="MORNING">Morning (8:00 AM)</option>
                          <option value="AFTERNOON">Afternoon (2:00 PM)</option>
                          <option value="BAR_1130">Bar Boy (11:30 AM)</option>
                          <option value="DAY_OFF">Day Off</option>
                        </>
                      )}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdminAction}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {savingAdminAction ? 'Saving...' : 'Save Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Modal 2: Upload Weekly Rota CSV */}
      {isAdmin && activeModal === 'upload-rota' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-stone-900" />
                <h3 className="text-base font-bold text-stone-900">
                  Upload Weekly Staff Rota (CSV)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs text-stone-600">
              <p>
                Upload a CSV with columns:{' '}
                <strong className="text-stone-900">
                  Staff Name, Role, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday
                </strong>
                . Supports <strong>AM</strong>, <strong>PM</strong>,{' '}
                <strong>11AM</strong>, <strong>11:30</strong>, <strong>OFF</strong>,
                and <strong>BAR</strong> (Destiny is skipped automatically if present).
              </p>

              <button
                type="button"
                onClick={handleDownloadRotaTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 font-semibold text-stone-800 hover:bg-stone-100"
              >
                <Download className="h-4 w-4" />
                Download Sample Rota CSV Template
              </button>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50 p-6 text-center hover:border-amber-500 hover:bg-amber-50/40">
                <Upload className="h-6 w-6 text-amber-600" />
                <span className="mt-2 text-sm font-semibold text-stone-900">
                  {savingAdminAction
                    ? 'Uploading weekly rota...'
                    : 'Choose Weekly Rota CSV File'}
                </span>
                <span className="mt-0.5 text-[11px] text-stone-500">
                  Updates everyone&apos;s shift schedule in Neon immediately
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={savingAdminAction}
                  onChange={handleRotaFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}