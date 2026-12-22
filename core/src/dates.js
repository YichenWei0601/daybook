export const WEEKDAYS_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function toDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayString() {
  return toDateString(new Date());
}

export function dateParts(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  const weekdayIndex = date.getDay();
  return {
    year,
    month,
    day,
    weekdayIndex,
    weekday: WEEKDAYS_FULL[weekdayIndex],
    weekdayShort: WEEKDAYS_SHORT[weekdayIndex],
    monthName: MONTH_NAMES[month - 1],
    monthShort: MONTH_NAMES_SHORT[month - 1],
    monthPadded: pad2(month),
    dayPadded: pad2(day),
  };
}

export function normalizeDateValue(value, fallback) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toDateString(value);
  }
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(String(value ?? '').trim());
  if (match) {
    const candidate = `${match[1]}-${pad2(match[2])}-${pad2(match[3])}`;
    if (dateParts(candidate)) return candidate;
  }
  return fallback;
}

/** "December 21, 2026" */
export function formatDate(dateStr) {
  const p = dateParts(dateStr);
  if (!p) return String(dateStr || '');
  return `${p.monthName} ${p.day}, ${p.year}`;
}

/** "Dec 21" */
export function formatMonthDay(dateStr) {
  const p = dateParts(dateStr);
  if (!p) return String(dateStr || '');
  return `${p.monthShort} ${p.day}`;
}

/** "Dec 21, 2026" */
export function formatMonthDayYear(dateStr) {
  const p = dateParts(dateStr);
  if (!p) return String(dateStr || '');
  return `${p.monthShort} ${p.day}, ${p.year}`;
}

/** "Tuesday, December 22, 2026" */
export function formatWeekdayDate(dateStr) {
  const p = dateParts(dateStr);
  if (!p) return String(dateStr || '');
  return `${p.weekday}, ${formatDate(dateStr)}`;
}

export function dayOfYear(dateStr) {
  const p = dateParts(dateStr);
  if (!p) return 1;
  const start = new Date(p.year, 0, 1);
  const current = new Date(p.year, p.month - 1, p.day);
  return Math.round((current.getTime() - start.getTime()) / 86400000) + 1;
}

export function daysInYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}
