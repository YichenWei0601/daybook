import { normalizeLang } from './i18n.js';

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

export const WEEKDAYS_FULL_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
export const WEEKDAYS_SHORT_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export const MONTH_NAMES_ZH = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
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

/** "15:30" (24-hour local time). */
export function toTimeString(date = new Date()) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Accept "15:30", "15:30:00", "9:05" or "1530" and return "HH:mm"; otherwise the fallback. */
export function normalizeTimeValue(value, fallback = '') {
  const raw = String(value ?? '').trim();
  let match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  if (!match) match = /^(\d{2})(\d{2})$/.exec(raw);
  if (match) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${pad2(hours)}:${pad2(minutes)}`;
    }
  }
  return fallback;
}

export function dateParts(dateStr, lang = 'en') {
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
  const normalized = normalizeLang(lang);
  const zh = normalized === 'zh';
  return {
    lang: normalized,
    year,
    month,
    day,
    weekdayIndex,
    weekday: zh ? WEEKDAYS_FULL_ZH[weekdayIndex] : WEEKDAYS_FULL[weekdayIndex],
    weekdayShort: zh ? WEEKDAYS_SHORT_ZH[weekdayIndex] : WEEKDAYS_SHORT[weekdayIndex],
    monthName: zh ? MONTH_NAMES_ZH[month - 1] : MONTH_NAMES[month - 1],
    monthShort: zh ? MONTH_NAMES_ZH[month - 1] : MONTH_NAMES_SHORT[month - 1],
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

/** "December 21, 2026" · "2026年12月21日" */
export function formatDate(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.year}年${p.month}月${p.day}日`;
  return `${p.monthName} ${p.day}, ${p.year}`;
}

/** "Dec 21" · "12月21日" */
export function formatMonthDay(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.month}月${p.day}日`;
  return `${p.monthShort} ${p.day}`;
}

/** "Dec 21, 2026" · "2026年12月21日" */
export function formatMonthDayYear(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.year}年${p.month}月${p.day}日`;
  return `${p.monthShort} ${p.day}, ${p.year}`;
}

/** "Tuesday, December 22, 2026" · "2026年12月22日 星期二" */
export function formatWeekdayDate(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.year}年${p.month}月${p.day}日 ${p.weekday}`;
  return `${p.weekday}, ${formatDate(dateStr)}`;
}

/** "December 2026" · "2026年12月" */
export function formatMonthYear(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.year}年${p.month}月`;
  return `${p.monthName} ${p.year}`;
}

/** "Dec 2026" · "2026年12月" */
export function formatMonthYearShort(dateStr, lang = 'en') {
  const p = dateParts(dateStr, lang);
  if (!p) return String(dateStr || '');
  if (p.lang === 'zh') return `${p.year}年${p.month}月`;
  return `${p.monthShort} ${p.year}`;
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
