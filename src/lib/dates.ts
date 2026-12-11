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

/** El periodo anterior */
export function prevPeriod(period: Period, type: PeriodType): Period {
  const { year, month, day } = parseISO(period.start);

  if(day > 1) return getPeriod(toISO(year, month, day - 1), type);

  return month === 1
    ? getPeriod(toISO(year - 1, 12, 31), type)
    : getPeriod(toISO(year, month - 1, daysInMonth(year, month - 1)), type);
}

/** Lee una clave de periodo de la URL ("2026-12-Q1" o "2026-12"). null si no es válida. */
export function periodFromKey(key: string | null | undefined, type: PeriodType): Period | null {
  const match = /^(\d{4})-(\d{2})(?:-Q([12]))?$/.exec(key ?? '');
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const half = match[3];

  if(month < 1 || month > 12) return null;

  if(type === 'mensual') return half ? null : getPeriod(toISO(year, month, 1), type);
  if(!half) return null;
  
  return getPeriod(toISO(year, month, half === '1' ? 1 : 16), type);
}

const monthYearFormatter = new Intl.DateTimeFormat('es-MX', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC'
})

/** "1-15 diciembre de 2026" o "diciembre de 2026" */
export function formatPeriod(period: Period, type: PeriodType): string {
  const start = parseISO(period.start);
  const end = parseISO(period.end);
  const monthYear = monthYearFormatter.format(new Date(Date.UTC(start.year, start.month - 1, 1)));

  return type === 'mensual' ? monthYear : `${start.day}-${end.day} ${monthYear}`;
}

/** `count` periodos seguidos a partir de `first` (incluido). */
export function periodsFrom(first: Period, count: number, type: PeriodType): Period[] {
  const periods = [first];
  while (periods.length < count) periods.push(nextPeriod(periods[periods.length - 1], type));
  return periods;
}