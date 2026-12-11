import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';

export const TZ = 'America/Mexico_City';

export type PeriodType = 'quincenal' | 'mensual';

export interface Period {
  key: string; // "2026-12-Q1", "2026-12-Q2" o "2026-12"
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
}

/** Hoy en México, como YYYY-MM-DD (aunque el servidor esté en otra zona). */
export function todayISO(): string {
  return format(TZDate.tz(TZ), 'yyyy-MM-dd');
}

/** Días del mes. month va de 1 a 12. */
export function daysInMonth(year: number, month: number): number {
  // El día 0 del mes siguiente es el último día de este mes
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function parseISO(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

/** ¿En qué periodo cae una fecha? */
export function getPeriod(date: string, type: PeriodType): Period {
  const { year, month, day } = parseISO(date);
  const ym = `${year}-${pad(month)}`;
  const last = daysInMonth(year, month);

  if (type === 'mensual') {
    return { key: ym, start: toISO(year, month, 1), end: toISO(year, month, last) };
  }

  return day <= 15
    ? { key: `${ym}-Q1`, start: toISO(year, month, 1), end: toISO(year, month, 15) }
    : { key: `${ym}-Q2`, start: toISO(year, month, 16), end: toISO(year, month, last) };
}

/** El periodo siguiente (para avanzar con flechas en la tabla). */
export function nextPeriod(period: Period, type: PeriodType): Period {
  const { year, month, day } = parseISO(period.end);
  const isLastDay = day === daysInMonth(year, month);
  if (!isLastDay) return getPeriod(toISO(year, month, day + 1), type);
  return month === 12
    ? getPeriod(toISO(year + 1, 1, 1), type)
    : getPeriod(toISO(year, month + 1, 1), type);
}

const dateFormatter = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
})

/** '2026-03-01' -> '1 mar 2026' */
export function formatDate(date: string): string {
  const {year, month, day} = parseISO(date);
  return dateFormatter.format(new Date(Date.UTC(year, month - 1, day)));
}

/** La misma fecha N años después (solo para usar como límite de un rango). */
export function addYears(date: string, years: number): string {
  const { year, month, day } = parseISO(date);
  return toISO(year + years, month, day);
}