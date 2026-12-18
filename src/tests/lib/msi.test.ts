import { describe, expect, it } from 'vitest';
import { cardCharges, monthlyDates, msiCharges, splitEven } from '@/lib/msi';

describe('MSI', () => {
  it('reparte exacto y los centavos sobrantes van primero', () => {
    expect(splitEven(100, 3)).toEqual([34, 33, 33]);
    expect(splitEven(1_200_000, 12).every((x) => x === 100_000)).toBe(true);
  });

  it('una mensualidad por mes, recortando días que no existen', () => {
    expect(monthlyDates('2026-11-30', 4)).toEqual(['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28']);
    expect(monthlyDates('2026-12-31', 3)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
  });

  it('reembolso parcial: las que faltan se recalculan en partes iguales', () => {
    // $1,200 a 6 meses = 200 c/u. Después de 2 cargos llega un reembolso de $300.
    const { charges, credits } = msiCharges({ date: '2026-10-10', amountCents: 120_000 }, 6, [
      { date: '2026-11-15', amountCents: 30_000 },
    ]);
    // Faltaban 4 × 200 = 800; quedan 500 entre 4 = 125
    expect(charges.map((c) => c.amountCents)).toEqual([20_000, 20_000, 12_500, 12_500, 12_500, 12_500]);
    expect(credits).toEqual([]);
  });

  it('reembolso que cubre lo que falta: se cancelan y el resto es saldo a favor', () => {
    const { charges, credits } = msiCharges({ date: '2026-10-10', amountCents: 60_000 }, 3, [
      { date: '2026-11-15', amountCents: 50_000 },
    ]);
    expect(charges.map((c) => c.amountCents)).toEqual([20_000, 20_000, 0]);
    expect(credits).toEqual([{ date: '2026-11-15', amountCents: 30_000 }]);
  });

  it('cardCharges: normal, MSI y sus reembolsos sin contarlos doble', () => {
    const rows = [
      { id: 'a', date: '2026-12-01', type: 'gasto', amountCents: 5_000, refundOfId: null, msiMonths: null },
      { id: 'b', date: '2026-12-02', type: 'reembolso', amountCents: 1_000, refundOfId: 'a', msiMonths: null },
      { id: 'tv', date: '2026-12-05', type: 'gasto', amountCents: 30_000, refundOfId: null, msiMonths: 3 },
      { id: 'r', date: '2026-12-06', type: 'reembolso', amountCents: 3_000, refundOfId: 'tv', msiMonths: null },
    ];
    expect(cardCharges(rows)).toEqual([
      { date: '2026-12-01', amountCents: 5_000 },
      { date: '2026-12-02', amountCents: -1_000 },
      // TV: el primer cargo (5 dic) ya estaba; faltaban 20,000 − 3,000 = 17,000 entre 2
      { date: '2026-12-05', amountCents: 10_000 },
      { date: '2027-01-05', amountCents: 8_500 },
      { date: '2027-02-05', amountCents: 8_500 },
    ]);
  });
});