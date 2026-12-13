import { describe, expect, it } from 'vitest';
import { buildPeriodSummary, lineStatus, type BudgetLineData, type BudgetMovement } from '@/lib/budget';
import { getPeriod } from '@/lib/dates';

const categories = [
  { id: 'c-ing', name: 'Ingresos', section: 'ingreso' as const },
  { id: 'c-fijos', name: 'Gastos fijos', section: 'gasto' as const },
  { id: 'c-hogar', name: 'Hogar', section: 'gasto' as const },
];

const sueldo: BudgetLineData = {
  id: 'sueldo', name: 'Sueldo', categoryId: 'c-ing', kind: 'ingreso', status: 'activa',
  schedule: { type: 'dias_del_mes', days: [15, 'fin'] },
  amounts: [{ amountCents: 1_400_000, effectiveFrom: '2026-01-01' }],
};
const luz: BudgetLineData = {
  id: 'luz', name: 'Luz', categoryId: 'c-fijos', kind: 'gasto', status: 'activa',
  schedule: { type: 'cada_n_meses', every: 2, fromMonth: 2, day: 15 },
  amounts: [{ amountCents: 80_000, effectiveFrom: '2026-01-01' }],
};
const renta: BudgetLineData = {
  id: 'renta', name: 'Renta', categoryId: 'c-fijos', kind: 'gasto', status: 'activa',
  schedule: { type: 'dias_del_mes', days: [1] },
  amounts: [{ amountCents: 500_000, effectiveFrom: '2026-01-01' }],
};
const gas: BudgetLineData = {
  id: 'gas', name: 'Gas', categoryId: 'c-hogar', kind: 'gasto', status: 'activa',
  schedule: { type: 'variable' }, amounts: [],
};

const mov = (budgetLineId: string, date: string, amountCents: number, type = 'gasto', paymentMethodType: BudgetMovement['paymentMethodType'] = 'efectivo'): BudgetMovement =>
  ({ budgetLineId, date, amountCents, type, paymentMethodType });

describe('lineStatus', () => {
  it('gastos: ok, cerca (80%), excedido y sin presupuesto', () => {
    expect(lineStatus('gasto', 10_000, 7_999)).toBe('ok');
    expect(lineStatus('gasto', 10_000, 8_000)).toBe('cerca');
    expect(lineStatus('gasto', 10_000, 10_000)).toBe('cerca');
    expect(lineStatus('gasto', 10_000, 10_001)).toBe('excedido');
    expect(lineStatus('gasto', 0, 500)).toBe('sin_presupuesto');
  });

  it('ingresos: pendiente o cumplido', () => {
    expect(lineStatus('ingreso', 10_000, 5_000)).toBe('pendiente');
    expect(lineStatus('ingreso', 10_000, 10_000)).toBe('cumplido');
  });
});

describe('buildPeriodSummary', () => {
  const lines = [sueldo, luz, renta, gas];

  it('presupuesto con el motor de frecuencias (Q1 de diciembre)', () => {
    const s = buildPeriodSummary({ period: getPeriod('2026-12-01', 'quincenal'), categories, lines, movements: [], carryOverCents: 0 });
    const budgetOf = (id: string) => s.groups.flatMap((g) => g.rows).find((r) => r.id === id)?.budgetCents;
    expect(budgetOf('sueldo')).toBe(1_400_000); // solo el 15
    expect(budgetOf('luz')).toBe(80_000); // diciembre es par
    expect(budgetOf('renta')).toBe(500_000); // día 1
    expect(budgetOf('gas')).toBe(0); // variable
  });

  it('real, totales, efectivo vs TDC y sobrante', () => {
    const s = buildPeriodSummary({
      period: getPeriod('2026-12-20', 'quincenal'), // Q2: sueldo del 31, sin luz ni renta
      categories,
      lines,
      carryOverCents: 100_000,
      movements: [
        mov('sueldo', '2026-12-31', 1_400_000, 'ingreso'),
        mov('gas', '2026-12-18', 45_000),
        mov('gas', '2026-12-22', 20_000, 'gasto', 'tdc'),
        mov('renta', '2026-12-01', 500_000), // otro periodo: se ignora
      ],
    });
    expect(s.income).toEqual({ budgetCents: 1_400_000, realCents: 1_400_000 });
    expect(s.expense).toEqual({ budgetCents: 0, realCents: 65_000, cashCents: 45_000 });
    expect(s.available.realCents).toBe(1_500_000);
    expect(s.leftover.realCents).toBe(1_500_000 - 45_000); // la TDC no sale del efectivo
    // Los conceptos activos siempre aparecen, aunque no toquen en este periodo
    expect(s.groups.map((g) => g.name)).toEqual(['Ingresos', 'Gastos fijos', 'Hogar']);
  });

  it('alertas: concepto excedido y presupuesto mayor a lo disponible', () => {
    const s = buildPeriodSummary({
      period: getPeriod('2026-12-01', 'quincenal'),
      categories,
      lines: [luz, renta], // sin sueldo: gastos > disponible
      carryOverCents: 0,
      movements: [mov('luz', '2026-12-15', 95_000)],
    });
    // Sin ingresos: lo presupuestado no alcanza y el efectivo queda en negativo
    expect(s.alerts.map((a) => a.kind)).toEqual(['sobregiro', 'negativo', 'excedido']);
    expect(s.alerts[2]).toMatchObject({
      level: 'danger',
      lineId: 'luz',
      message: 'Luz: $950.00 de $800.00 presupuestados',
    });
  });

  it('un concepto inactivo no presupuesta, pero muestra su real si lo hay', () => {
    const inactive = { ...renta, status: 'inactiva' as const };
    const empty = buildPeriodSummary({ period: getPeriod('2026-12-01', 'quincenal'), categories, lines: [inactive], movements: [], carryOverCents: 0 });
    expect(empty.groups).toEqual([]);

    const withReal = buildPeriodSummary({ period: getPeriod('2026-12-01', 'quincenal'), categories, lines: [inactive], movements: [mov('renta', '2026-12-02', 1_000)], carryOverCents: 0 });
    expect(withReal.groups[0].rows[0]).toMatchObject({ inactive: true, budgetCents: 0, realCents: 1_000 });
  });

  it('respeta el orden de categorías recibido', () => {
    const s = buildPeriodSummary({ period: getPeriod('2026-12-01', 'quincenal'), categories: [...categories].reverse(), lines, movements: [mov('gas', '2026-12-02', 100)], carryOverCents: 0 });
    expect(s.groups.map((g) => g.id)).toEqual(['c-hogar', 'c-fijos', 'c-ing']);
  });
});