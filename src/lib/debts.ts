import { addYears } from './dates';
import { project, type AmountVersion, type Schedule } from './schedule';

export interface PayoffEstimate {
  date: string; // fecha del pago con el que se liquida
  payments: number; // cuántos pagos faltan
}

/**
 * Si pagas lo ideal en cada fecha de la frecuencia, ¿cuándo terminas?
 * null si no se puede estimar: frecuencia variable, sin monto, o más de 30 años.
 */
export function estimatePayoff(
  schedule: Schedule,
  amounts: AmountVersion[],
  remainingCents: number,
  from: string,
): PayoffEstimate | null {
  if (remainingCents <= 0) return { date: from, payments: 0 };
  if (schedule.type === 'variable') return null;

  let paid = 0;
  let payments = 0;
  for (const o of project(schedule, amounts, from, addYears(from, 30))) {
    paid += o.amountCents;
    payments += 1;
    if (paid >= remainingCents) return { date: o.date, payments };
  }
  return null;
}