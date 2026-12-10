import { z } from 'zod';
import { daysInMonth, parseISO, toISO } from './dates';

// ---------- Esquema (se guarda como JSON en la base) ----------

/** Un día del mes (1 a 31) o 'fin' = último día del mes. */
const dayOfMonth = z.union([z.number().int().min(1).max(31), z.literal('fin')]);

export const scheduleSchema = z.discriminatedUnion('type', [
  // Uno o varios días de cada mes. Quincenal típico: [15, 'fin']
  z.object({
    type: z.literal('dias_del_mes'),
    days: z.array(dayOfMonth).min(1),
  }),
  // Cada N meses a partir de un mes. Bimestral pares: every 2, fromMonth 2. Anual: every 12.
  z.object({
    type: z.literal('cada_n_meses'),
    every: z.number().int().min(2).max(12),
    fromMonth: z.number().int().min(1).max(12),
    day: dayOfMonth,
  }),
  // Cada semana, en un día de la semana (0 = domingo ... 6 = sábado)
  z.object({
    type: z.literal('semanal'),
    weekday: z.number().int().min(0).max(6),
  }),
  // Sin fecha fija: no se proyecta, se registra cuando llega
  z.object({ type: z.literal('variable') }),
]);

export type Schedule = z.infer<typeof scheduleSchema>;

// ---------- Fechas en que cae ----------

/** Convierte 31 en febrero -> 28/29, y 'fin' -> último día. */
function resolveDay(day: number | 'fin', year: number, month: number): number {
  const last = daysInMonth(year, month);
  return day === 'fin' ? last : Math.min(day, last);
}

/** Lista de meses {year, month} entre dos fechas, inclusive. */
function monthsBetween(start: string, end: string) {
  const s = parseISO(start);
  const e = parseISO(end);
  const months: { year: number; month: number }[] = [];
  let { year, month } = s;
  while (year < e.year || (year === e.year && month <= e.month)) {
    months.push({ year, month });
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return months;
}

/** Todas las fechas (YYYY-MM-DD, ordenadas, sin repetir) en que cae, entre start y end inclusive. */
export function occurrences(schedule: Schedule, start: string, end: string): string[] {
  const dates = new Set<string>();

  switch (schedule.type) {
    case 'variable':
      return [];

    case 'dias_del_mes':
      for (const { year, month } of monthsBetween(start, end)) {
        for (const day of schedule.days) {
          dates.add(toISO(year, month, resolveDay(day, year, month)));
        }
      }
      break;

    case 'cada_n_meses':
      for (const { year, month } of monthsBetween(start, end)) {
        // ¿Cuántos meses han pasado desde fromMonth? Debe ser múltiplo de every.
        const diff = (month - schedule.fromMonth + 12) % 12;
        if (diff % schedule.every === 0) {
          dates.add(toISO(year, month, resolveDay(schedule.day, year, month)));
        }
      }
      break;

    case 'semanal': {
      const { year, month, day } = parseISO(start);
      const cursor = new Date(Date.UTC(year, month - 1, day));
      // Avanza hasta el primer día de la semana buscado
      const offset = (schedule.weekday - cursor.getUTCDay() + 7) % 7;
      cursor.setUTCDate(cursor.getUTCDate() + offset);
      while (cursor.toISOString().slice(0, 10) <= end) {
        dates.add(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 7);
      }
      break;
    }
  }

  return [...dates].filter((d) => d >= start && d <= end).sort();
}

// ---------- Montos con vigencia ----------

export interface AmountVersion {
  amountCents: number;
  effectiveFrom: string; // YYYY-MM-DD
}

/** El monto vigente en una fecha: la versión más reciente con effectiveFrom <= fecha. */
export function amountAt(versions: AmountVersion[], date: string): number {
  let current: AmountVersion | undefined;
  for (const v of versions) {
    if (v.effectiveFrom <= date && (!current || v.effectiveFrom > current.effectiveFrom)) {
      current = v;
    }
  }
  return current?.amountCents ?? 0;
}

/** Lo que se espera de una partida en un rango: cada fecha con su monto vigente. */
export function project(
  schedule: Schedule,
  versions: AmountVersion[],
  start: string,
  end: string,
): { date: string; amountCents: number }[] {
  return occurrences(schedule, start, end)
    .map((date) => ({ date, amountCents: amountAt(versions, date) }))
    .filter((o) => o.amountCents > 0);
}