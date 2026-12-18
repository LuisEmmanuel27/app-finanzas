import { describe, expect, it } from 'vitest';
import { buildCardSummary, cutDateFor, dueDateFor } from '@/lib/cards';

describe('cutDateFor / dueDateFor', () => {
  it('una compra cae en el corte de este mes o del siguiente', () => {
    expect(cutDateFor('2026-12-03', 5)).toBe('2026-12-05');
    expect(cutDateFor('2026-12-05', 5)).toBe('2026-12-05'); // el día de corte entra
    expect(cutDateFor('2026-12-06', 5)).toBe('2027-01-05');
  });

  it('un corte el 31 se recorta en meses cortos', () => {
    expect(cutDateFor('2027-02-10', 31)).toBe('2027-02-28');
    expect(cutDateFor('2028-02-10', 31)).toBe('2028-02-29'); // bisiesto
  });

  it('fecha límite: mismo mes si el día es después del corte; si no, el siguiente', () => {
    expect(dueDateFor('2026-12-05', 25)).toBe('2026-12-25');
    expect(dueDateFor('2026-12-20', 10)).toBe('2027-01-10');
    expect(dueDateFor('2027-01-31', 30)).toBe('2027-02-28');
  });
});

describe('buildCardSummary', () => {
  const charges = [
    { date: '2026-11-10', amountCents: 100_000 }, // corte 5 dic, pagar el 25 dic
    { date: '2026-11-20', amountCents: -20_000 }, // reembolso, mismo corte
    { date: '2026-12-10', amountCents: 50_000 }, // corte 5 ene (abierto)
  ];

  it('separa lo que ya cortó de lo que sigue abierto', () => {
    const s = buildCardSummary(charges, 0, 5, 25, '2026-12-14');
    expect(s.statements.map((x) => [x.cutDate, x.chargesCents, x.status])).toEqual([
      ['2026-12-05', 80_000, 'por_pagar'],
      ['2027-01-05', 50_000, 'abierto'],
    ]);
    expect(s).toMatchObject({ dueCents: 80_000, nextDueDate: '2026-12-25', openCents: 50_000, balanceCents: 130_000 });
  });

  it('los pagos van primero al corte más viejo; lo de más queda a favor', () => {
    const partial = buildCardSummary(charges, 90_000, 5, 25, '2026-12-14');
    expect(partial.statements[0]).toMatchObject({ paidCents: 80_000, pendingCents: 0, status: 'pagado' });
    expect(partial.statements[1]).toMatchObject({ paidCents: 10_000, pendingCents: 40_000 });
    expect(partial).toMatchObject({ dueCents: 0, nextDueDate: null, balanceCents: 40_000, creditCents: 0 });

    expect(buildCardSummary(charges, 140_000, 5, 25, '2026-12-14')).toMatchObject({ balanceCents: 0, creditCents: 10_000 });
  });

  it('marca vencido lo que no pagaste a tiempo', () => {
    expect(buildCardSummary(charges, 0, 5, 25, '2026-12-26').statements[0].status).toBe('vencido');
  });
});

describe('tarjeta con MSI', () => {
  it('las mensualidades de cortes que no empiezan son futuras, no del corte abierto', () => {
    // Corte día 5, paga el 25. Hoy 14 dic: el corte abierto es el del 5 ene.
    const charges = [
      { date: '2026-12-10', amountCents: 10_000 }, // mensualidad 1
      { date: '2027-01-10', amountCents: 10_000 }, // 2 (corte 5 feb)
      { date: '2027-02-10', amountCents: 10_000 }, // 3 (corte 5 mar)
    ];
    const s = buildCardSummary(charges, 0, 5, 25, '2026-12-14');
    expect(s.statements.map((st) => st.status)).toEqual(['abierto', 'futuro', 'futuro']);
    expect(s).toMatchObject({ openCents: 10_000, futureCents: 20_000, balanceCents: 30_000, dueCents: 0 });
  });
});