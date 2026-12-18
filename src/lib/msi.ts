import { MSI_LENGTH } from '@/constants/global';
import { daysInMonth, parseISO, toISO } from './dates';

/** Meses que ofrecemos en el formulario. */
export const MSI_OPTIONS = Array.from({length: MSI_LENGTH}, (_, i) => i + 2); // [2, ..., MSI_LENGTH]

/**
 * Reparte un total en `n` partes enteras (centavos) que suman exacto.
 * Los centavos que sobran van a las primeras: 100 / 3 = 34, 33, 33.
 */
export function splitEven(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

/** La fecha de la compra y la misma fecha los meses siguientes (31 → último día del mes). */
export function monthlyDates(first: string, n: number): string[] {
  const { year, month, day } = parseISO(first);
  return Array.from({ length: n }, (_, i) => {
    const m0 = month - 1 + i;
    const y = year + Math.floor(m0 / 12);
    const m = (m0 % 12) + 1;
    return toISO(y, m, Math.min(day, daysInMonth(y, m)));
  });
}

export interface MsiCharge {
  number: number; // 1..n
  date: string; // cuándo se carga a la tarjeta
  amountCents: number; // 0 si un reembolso la canceló
}

export interface DatedAmount {
  date: string;
  amountCents: number;
}

/**
 * Las mensualidades de una compra a MSI con sus reembolsos aplicados (plan, decisión 13):
 * - Un reembolso baja lo que falta por cargar y las mensualidades que faltan se
 *   recalculan en partes iguales. Las ya cargadas (fecha <= reembolso) no se tocan.
 * - Si el reembolso cubre todo lo que falta, se cancelan y lo que sobra queda
 *   como saldo a favor de la tarjeta (`credits`).
 */
export function msiCharges(
  purchase: DatedAmount,
  months: number,
  refunds: DatedAmount[],
): { charges: MsiCharge[]; credits: DatedAmount[] } {
  const dates = monthlyDates(purchase.date, months);
  const amounts = splitEven(purchase.amountCents, months);
  const credits: DatedAmount[] = [];

  for (const r of [...refunds].sort((a, b) => a.date.localeCompare(b.date))) {
    const remaining = dates.flatMap((d, i) => (d > r.date ? [i] : []));
    const pending = remaining.reduce((t, i) => t + amounts[i], 0);

    if (r.amountCents >= pending) {
      for (const i of remaining) amounts[i] = 0;
      const extra = r.amountCents - pending;
      if (extra > 0) credits.push({ date: r.date, amountCents: extra });
    } else {
      const parts = splitEven(pending - r.amountCents, remaining.length);
      remaining.forEach((i, k) => (amounts[i] = parts[k]));
    }
  }

  return {
    charges: dates.map((date, i) => ({ number: i + 1, date, amountCents: amounts[i] })),
    credits,
  };
}

/** Un movimiento de la tarjeta, como sale de la base. */
export interface CardMovementRow {
  id: string;
  date: string;
  type: string; // 'gasto' | 'reembolso'
  amountCents: number;
  refundOfId: string | null;
  msiMonths: number | null; // solo en compras a MSI
}

/**
 * Lo que cada movimiento carga a la tarjeta, con su fecha:
 * - compra normal: todo el día de la compra
 * - compra a MSI: una mensualidad por mes, con sus reembolsos ya aplicados
 * - reembolso normal: resta el día que llega
 * - reembolso de una compra a MSI: ya va dentro de sus mensualidades
 */
export function cardCharges(rows: CardMovementRow[]): DatedAmount[] {
  const msi = new Map(rows.filter((r) => r.type === 'gasto' && r.msiMonths).map((r) => [r.id, r]));
  const result: DatedAmount[] = [];

  for (const r of rows) {
    if (r.type === 'gasto' && !msi.has(r.id)) {
      result.push({ date: r.date, amountCents: r.amountCents });
    } else if (r.type === 'reembolso' && !(r.refundOfId && msi.has(r.refundOfId))) {
      result.push({ date: r.date, amountCents: -r.amountCents });
    }
  }

  for (const p of msi.values()) {
    const refunds = rows.filter((r) => r.type === 'reembolso' && r.refundOfId === p.id);
    const { charges, credits } = msiCharges(p, p.msiMonths!, refunds);
    for (const c of charges) if (c.amountCents > 0) result.push({ date: c.date, amountCents: c.amountCents });
    for (const c of credits) result.push({ date: c.date, amountCents: -c.amountCents });
  }

  return result;
}