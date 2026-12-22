/// <reference types="vite/client" />

import type { DailyApi } from '../shared/types';

declare global {
  interface Window {
    daily: DailyApi;
  }
}

declare module '@daily/core/markdown' {
  export interface Heading {
    level: number;
    text: string;
    slug: string;
  }
  export function renderMarkdown(
    source: string,
    options?: {
      assetBase?: string;
      imageResolver?: (src: string) => string;
      basePath?: string;
      linkResolver?: (href: string) => string;
    }
  ): { html: string; headings: Heading[]; allHeadings: Heading[] };
  export function plainText(markdown: string): string;
  export function textStats(markdown: string): { wordCount: number; readingTime: number; charCount: number };
  export function excerpt(markdown: string, maxLength?: number): string;
}

declare module '@daily/core/dates' {
  export const WEEKDAYS_FULL: string[];
  export const WEEKDAYS_SHORT: string[];
  export const MONTH_NAMES: string[];
  export const MONTH_NAMES_SHORT: string[];
  export function pad2(value: number): string;
  export function toDateString(date?: Date): string;
  export function todayString(): string;
  export function dateParts(dateStr: string): {
    year: number;
    month: number;
    day: number;
    weekdayIndex: number;
    weekday: string;
    weekdayShort: string;
    monthName: string;
    monthShort: string;
    monthPadded: string;
    dayPadded: string;
  } | null;
  export function formatDate(dateStr: string): string;
  export function formatMonthDay(dateStr: string): string;
  export function formatMonthDayYear(dateStr: string): string;
  export function formatWeekdayDate(dateStr: string): string;
  export function dayOfYear(dateStr: string): number;
  export function daysInYear(year: number): number;
}

export {};
