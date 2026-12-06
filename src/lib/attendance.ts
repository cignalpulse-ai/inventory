export type ShiftType = 'MORNING' | 'AFTERNOON' | 'SUNDAY';
export type AttendanceStatus =
  | 'ON_TIME'
  | 'LATE'
  | 'DAY_OFF'
  | 'ABSENT'
  | 'LEAVE'
  | 'MATERNITY_LEAVE'
  | 'SICK_WITH_EXCUSE'
  | 'SICK_WITHOUT_EXCUSE';

export interface AttendanceEntry {
  id: string;
  date: string; // YYYY-MM-DD
  dayName: string;
  staffName: string;
  role: string;
  shift: ShiftType;
  status: AttendanceStatus;
  clockInTime: string; // HH:MM (24h) or '--'
  clockOutTime: string; // HH:MM (24h) or '--'
  minutesLate: number;
  penaltyGhs: number;
  monthlyLateCount?: number;
  monthlyFlagged?: boolean;
  notes: string;
}

export function getLocalDateISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTime24(now: Date = new Date()): string {
  const hours = String(now.getHours()).padStart(2, '0');
  const mins = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

export function formatDisplayTime12(time24: string): string {
  if (!time24 || time24 === '--' || !time24.includes(':')) return '--';
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${suffix}`;
}

export function isSundayDate(dateISO: string): boolean {
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d).getDay() === 0;
}

export function getDayLabel(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
- Punctuality rules:
- - Sunday: latest 11:00 AM
- - Morning shift: latest 8:00 AM
- - Afternoon shift: latest 2:00 PM (14:00)
- Every lateness = GHS 20 fine.
 */
export function evaluatePunctuality(
  dateISO: string,
  shift: ShiftType,
  time24: string
): {
  status: 'ON_TIME' | 'LATE';
  minutesLate: number;
  penaltyGhs: number;
  cutoffLabel: string;
} {
  const [h, m] = time24.split(':').map(Number);
  const actualMinutes = h * 60 + m;

  if (isSundayDate(dateISO) || shift === 'SUNDAY') {
    const cutoffMinutes = 11 * 60;
    const diff = actualMinutes - cutoffMinutes;
    return {
      status: diff > 0 ? 'LATE' : 'ON_TIME',
      minutesLate: diff > 0 ? diff : 0,
      penaltyGhs: diff > 0 ? 20 : 0,
      cutoffLabel: '11:00 AM (Sunday)',
    };
  }

  if (shift === 'MORNING') {
    const cutoffMinutes = 8 * 60;
    const diff = actualMinutes - cutoffMinutes;
    return {
      status: diff > 0 ? 'LATE' : 'ON_TIME',
      minutesLate: diff > 0 ? diff : 0,
      penaltyGhs: diff > 0 ? 20 : 0,
      cutoffLabel: '8:00 AM (Morning Shift)',
    };
  }

  const cutoffMinutes = 14 * 60; // 2:00 PM
  const diff = actualMinutes - cutoffMinutes;
  return {
    status: diff > 0 ? 'LATE' : 'ON_TIME',
    minutesLate: diff > 0 ? diff : 0,
    penaltyGhs: diff > 0 ? 20 : 0,
    cutoffLabel: '2:00 PM (Afternoon Shift)',
  };
}