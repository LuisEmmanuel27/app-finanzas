import { describe, expect, it } from 'vitest';
import { estimatePayoff } from '@/lib/debts';

const amounts = [{ amountCents: 20_000, effectiveFrom: '2026-01-01' }];

describe('estimatePayoff', () => {
  it('cuenta los pagos hasta cubrir lo que falta', () => {
    // $700 a $200 los días 1 y 16, desde el 14 dic: 16 dic, 1 ene, 16 ene y 1 feb
    expect(estimatePayoff({ type: 'dias_del_mes', days: [1, 16] }, amounts, 70_000, '2026-12-14')).toEqual({
      date: '2027-02-01',
      payments: 4,
    });
  });

  it('ya liquidada, variable o sin monto', () => {
    expect(estimatePayoff({ type: 'variable' }, amounts, 0, '2026-12-14')).toEqual({ date: '2026-12-14', payments: 0 });
    expect(estimatePayoff({ type: 'variable' }, amounts, 1, '2026-12-14')).toBeNull();
    expect(estimatePayoff({ type: 'dias_del_mes', days: [1] }, [], 1, '2026-12-14')).toBeNull();
  });
});